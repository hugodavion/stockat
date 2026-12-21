import { isDayClosed } from "@/lib/closures";
import { bumpInventory, db } from "@/lib/db";
import { bumpLanRefresh, isLanClient, lanRpc } from "@/lib/lanClient";
import { localDay } from "@/lib/receiptsBook";
import { newId, nowIso } from "@/lib/format";
import { stockOf } from "@/lib/stock";
import type { PaymentMethod, Reservation } from "@/lib/types";

export async function saveReservation(input: {
  id?: string;
  externalOrderId?: string;
  productId: string;
  partyId: string;
  quantity: number;
  expiresAt: string;
  deposit: number;
  depositPaymentMethod: PaymentMethod;
  depositReference?: string;
  note?: string;
}) {
  if (isLanClient()) {
    const resId = await lanRpc<string>("saveReservation", input);
    bumpLanRefresh();
    return resId;
  }
  if (!Number.isSafeInteger(input.quantity) || input.quantity <= 0) throw new Error("Quantité invalide.");
  const expires = new Date(input.expiresAt);
  if (Number.isNaN(expires.getTime()) || expires <= new Date()) throw new Error("Choisissez une échéance future.");
  let id = input.id ?? newId();
  await db.transaction("rw", [db.products, db.movements, db.parties, db.reservations, db.settings, db.closures], async () => {
    if (input.externalOrderId) {
      const existing = await db.reservations.where("externalOrderId").equals(input.externalOrderId).first();
      if (existing) {
        id = existing.id;
        return;
      }
    }
    const previous = input.id ? await db.reservations.get(input.id) : undefined;
    if (previous && (await db.settings.get("main"))?.closeDays === true) {
      const depositCents = Math.max(0, Math.round(input.deposit * 100));
      // Without any deposit, before or after, there is no line in the book to protect.
      const depositChanged =
        (previous.depositCents > 0 || depositCents > 0) &&
        (depositCents !== previous.depositCents || input.depositPaymentMethod !== previous.depositPaymentMethod);
      // The deposit is a line of the receipts book on the day it was taken: a closed day must not change.
      if (depositChanged && isDayClosed(localDay(previous.createdAt), await db.closures.toArray(), new Date())) {
        throw new Error("L'acompte de cette réservation date d'une journée clôturée : il ne peut plus être modifié.");
      }
    }
    const [product, party] = await Promise.all([
      db.products.get(input.productId),
      db.parties.get(input.partyId),
    ]);
    if (!product || product.archived === 1) throw new Error("Article introuvable.");
    if (input.externalOrderId && product.status === "restauration") {
      throw new Error(`${product.name} est en cours de restauration.`);
    }
    if (!party || party.kind !== "client") throw new Error("Choisissez un client.");
    const movements = await db.movements.where("productId").equals(product.id).toArray();
    const reservations = await db.reservations.where("[productId+status]").equals([product.id, "active"]).toArray();
    const reserved = reservations.filter((item) => item.id !== input.id).reduce((sum, item) => sum + item.quantity, 0);
    if (input.quantity > stockOf(product, movements).available - reserved) {
      throw new Error("Stock disponible insuffisant pour cette réservation.");
    }
    const stamp = nowIso();
    const reservation: Reservation = {
      id,
      productId: product.id,
      partyId: party.id,
      quantity: input.quantity,
      reservedAt: input.id ? (await db.reservations.get(input.id))?.reservedAt ?? stamp : stamp,
      expiresAt: expires.toISOString(),
      depositCents: Math.max(0, Math.round(input.deposit * 100)),
      depositPaymentMethod: input.depositPaymentMethod,
      depositReference: input.depositReference?.trim() ?? "",
      status: "active",
      note: input.note?.trim() ?? "",
      externalOrderId: input.externalOrderId ?? previous?.externalOrderId,
      createdAt: input.id ? (await db.reservations.get(input.id))?.createdAt ?? stamp : stamp,
      updatedAt: stamp,
    };
    await db.reservations.put(reservation);
    await db.products.update(product.id, { status: "reserve", updatedAt: stamp });
  });
  bumpInventory();
  return id;
}

export async function cancelReservation(id: string) {
  if (isLanClient()) {
    await lanRpc("cancelReservation", { id });
    bumpLanRefresh();
    return;
  }
  await db.transaction("rw", db.reservations, db.products, db.movements, async () => {
    const reservation = await db.reservations.get(id);
    if (!reservation || reservation.status !== "active") return;
    const stamp = nowIso();
    await db.reservations.update(id, { status: "cancelled", updatedAt: stamp });
    const remaining = await db.reservations
      .where("[productId+status]")
      .equals([reservation.productId, "active"])
      .filter((item) => item.id !== id)
      .count();
    const product = await db.products.get(reservation.productId);
    if (product && remaining === 0) {
      const movements = await db.movements.where("productId").equals(product.id).toArray();
      await db.products.update(product.id, {
        status: stockOf(product, movements).available <= 0 ? "vendu" : "en_stock",
        updatedAt: stamp,
      });
    }
  });
  bumpInventory();
}

export async function expireReservations(now = new Date().toISOString()) {
  if (isLanClient()) return 0;
  const expired = await db.reservations
    .where("status")
    .equals("active")
    .filter((item) => item.expiresAt <= now)
    .toArray();
  if (!expired.length) return 0;
  await db.transaction("rw", db.reservations, db.products, db.movements, async () => {
    const stamp = nowIso();
    for (const item of expired) {
      await db.reservations.update(item.id, { status: "expired", updatedAt: stamp });
      const remaining = await db.reservations
        .where("[productId+status]")
        .equals([item.productId, "active"])
        .filter((reservation) => reservation.id !== item.id && reservation.expiresAt > now)
        .count();
      if (remaining > 0) continue;
      const product = await db.products.get(item.productId);
      if (!product) continue;
      const movements = await db.movements.where("productId").equals(product.id).toArray();
      await db.products.update(product.id, {
        status: stockOf(product, movements).available <= 0 ? "vendu" : "en_stock",
        updatedAt: stamp,
      });
    }
  });
  bumpInventory();
  return expired.length;
}
