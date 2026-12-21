import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db, ensureSettings, saveSettings } from "@/lib/db";
import { cancelReservation, expireReservations, saveReservation } from "@/lib/reservations";
import type { Party, Product } from "@/lib/types";

const product: Product = {
  id: "p1",
  reference: "TBL-001",
  referenceNormalized: "tbl-001",
  name: "Table",
  description: "",
  category: "Table",
  purchasePrice: 100,
  salePrice: 250,
  initialStock: 1,
  alertThreshold: 0,
  photo: null,
  notes: "",
  status: "en_stock",
  archived: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const client: Party = {
  id: "c1",
  kind: "client",
  name: "Mme Martin",
  phone: "",
  email: "",
  address: "",
  note: "",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

beforeEach(async () => {
  await db.delete();
  await db.open();
  await ensureSettings();
  await db.products.add(product);
  await db.parties.add(client);
});

afterAll(async () => {
  await db.delete();
});

describe("réservations", () => {
  it("marque le meuble réservé et expire sans l’annuler", async () => {
    const past = new Date();
    past.setDate(past.getDate() + 1);
    const id = await saveReservation({
      productId: product.id,
      partyId: client.id,
      quantity: 1,
      expiresAt: past.toISOString(),
      deposit: 20,
      depositPaymentMethod: "cheque",
    });
    expect((await db.products.get(product.id))?.status).toBe("reserve");
    await expireReservations(new Date(past.getTime() + 1_000).toISOString());
    expect((await db.reservations.get(id))?.status).toBe("expired");
    expect((await db.products.get(product.id))?.status).toBe("en_stock");
  });

  it("remet le meuble en stock à l’annulation", async () => {
    const future = new Date();
    future.setDate(future.getDate() + 7);
    const id = await saveReservation({
      productId: product.id,
      partyId: client.id,
      quantity: 1,
      expiresAt: future.toISOString(),
      deposit: 0,
      depositPaymentMethod: "non_renseigne",
    });
    await cancelReservation(id);
    expect((await db.reservations.get(id))?.status).toBe("cancelled");
    expect((await db.products.get(product.id))?.status).toBe("en_stock");
  });
});

describe("acompte d'une journee cloturee", () => {
  async function oldReservation() {
    const expiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const id = await saveReservation({
      productId: product.id, partyId: client.id, quantity: 1, expiresAt, deposit: 20, depositPaymentMethod: "cheque",
    });
    // Taken 20 days ago, i.e. in a closed day.
    const created = new Date(Date.now() - 20 * 86_400_000).toISOString();
    await db.reservations.update(id, { createdAt: created, reservedAt: created });
    await saveSettings({ closeDays: true });
    return { id, expiresAt };
  }

  it("refuse de changer l'acompte", async () => {
    const { id, expiresAt } = await oldReservation();
    await expect(
      saveReservation({ id, productId: product.id, partyId: client.id, quantity: 1, expiresAt, deposit: 50, depositPaymentMethod: "cheque" }),
    ).rejects.toThrow("L'acompte de cette réservation date d'une journée clôturée : il ne peut plus être modifié.");
    await expect(
      saveReservation({ id, productId: product.id, partyId: client.id, quantity: 1, expiresAt, deposit: 20, depositPaymentMethod: "especes" }),
    ).rejects.toThrow("journée clôturée");
  });

  it("laisse changer l'echeance", async () => {
    const { id } = await oldReservation();
    const later = new Date(Date.now() + 14 * 86_400_000).toISOString();
    await saveReservation({ id, productId: product.id, partyId: client.id, quantity: 1, expiresAt: later, deposit: 20, depositPaymentMethod: "cheque" });
    expect((await db.reservations.get(id))?.expiresAt).toBe(later);
  });

  it("laisse changer le mode de paiement d'une reservation sans acompte", async () => {
    const expiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const id = await saveReservation({
      productId: product.id, partyId: client.id, quantity: 1, expiresAt, deposit: 0, depositPaymentMethod: "non_renseigne",
    });
    const created = new Date(Date.now() - 20 * 86_400_000).toISOString();
    await db.reservations.update(id, { createdAt: created, reservedAt: created });
    await saveSettings({ closeDays: true });
    await saveReservation({ id, productId: product.id, partyId: client.id, quantity: 1, expiresAt, deposit: 0, depositPaymentMethod: "especes" });
    expect((await db.reservations.get(id))?.depositPaymentMethod).toBe("especes");
  });
});

describe("imports web idempotents", () => {
  it("n'importe pas deux fois le même externalOrderId", async () => {
    const future = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const first = await saveReservation({
      externalOrderId: "web-res-1",
      productId: product.id,
      partyId: client.id,
      quantity: 1,
      expiresAt: future,
      deposit: 0,
      depositPaymentMethod: "non_renseigne",
    });
    const second = await saveReservation({
      externalOrderId: "web-res-1",
      productId: product.id,
      partyId: client.id,
      quantity: 1,
      expiresAt: future,
      deposit: 0,
      depositPaymentMethod: "non_renseigne",
    });
    expect(second).toBe(first);
    expect(await db.reservations.count()).toBe(1);
  });

  it("refuse une réservation web sur un article en restauration", async () => {
    await db.products.update(product.id, { status: "restauration" });
    const future = new Date(Date.now() + 7 * 86_400_000).toISOString();
    await expect(
      saveReservation({
        externalOrderId: "web-res-rest",
        productId: product.id,
        partyId: client.id,
        quantity: 1,
        expiresAt: future,
        deposit: 0,
        depositPaymentMethod: "non_renseigne",
      }),
    ).rejects.toThrow("restauration");
    expect(await db.reservations.count()).toBe(0);
  });
});
