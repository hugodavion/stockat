import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createProductFromChat } from "@/lib/assistant/tools";
import { exportBackup, importBackup } from "@/lib/backup";
import { db, ensureSettings } from "@/lib/db";
import { completeInventorySession, recordInventoryCount, startInventorySession } from "@/lib/inventorySessions";
import { saveMovement } from "@/lib/movements";
import { saveReservation } from "@/lib/reservations";
import { addRestorationCost, voidRestorationCost } from "@/lib/restoration";
import { saveSale, voidSale } from "@/lib/sales";
import { buildRows, buildStats, stockOf } from "@/lib/stock";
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
  initialStock: 2,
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

function future(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString();
}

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

describe("parcours de la boutique", () => {
  it("garde le stock, la réservation, la restauration et la marge alignés", async () => {
    const sessionId = await startInventorySession({ label: "Boutique", productIds: [product.id] });
    await recordInventoryCount(sessionId, product.id, 2);
    await completeInventorySession(sessionId);
    expect(await db.movements.count()).toBe(0);

    await addRestorationCost({
      productId: product.id,
      kind: "main_oeuvre",
      date: "2026-10-01T12:00:00.000Z",
      description: "Recollage",
      amount: 40,
    });
    expect((await db.products.get(product.id))?.status).toBe("restauration");

    const reservationId = await saveReservation({
      productId: product.id,
      partyId: client.id,
      quantity: 1,
      expiresAt: future(7),
      deposit: 50,
      depositPaymentMethod: "especes",
    });
    expect((await db.products.get(product.id))?.status).toBe("reserve");

    const freeSaleId = await saveSale({
      lines: [{ productId: product.id, quantity: 1, unitPrice: 250 }],
      date: "2026-10-22T12:00:00.000Z",
      paymentMethod: "carte",
      deliveryStatus: "non_requise",
      deliveryFee: 15,
    });
    const freeLine = (await db.movements.where("saleId").equals(freeSaleId).toArray())[0];
    expect(freeLine.purchaseUnitCostCents).toBe(10_000);
    expect(freeLine.restorationUnitCostCents).toBe(2_000);
    expect(freeLine.unitCostCents).toBe(12_000);
    expect((await db.sales.get(freeSaleId))?.deliveryFeeCents).toBe(1_500);
    expect((await db.products.get(product.id))?.status).toBe("reserve");
    expect(stockOf(product, await db.movements.toArray()).available).toBe(1);

    await expect(
      saveMovement({
        productId: product.id,
        type: "sortie",
        reason: "vente",
        quantity: 1,
        unitPrice: 250,
        date: "2026-10-23T12:00:00.000Z",
        party: "Autre client",
        note: "",
      }),
    ).rejects.toThrow("disponible");

    const reservedSaleId = await saveSale({
      lines: [{ productId: product.id, quantity: 1, unitPrice: 250 }],
      date: "2026-10-24T12:00:00.000Z",
      partyId: client.id,
      reservationId,
      paymentMethod: "especes",
      deliveryStatus: "non_requise",
    });
    expect((await db.reservations.get(reservationId))?.status).toBe("converted");
    expect((await db.products.get(product.id))?.status).toBe("vendu");
    expect(stockOf(product, await db.movements.toArray()).available).toBe(0);

    const rows = buildRows(await db.products.toArray(), await db.movements.toArray());
    const stats = buildStats(await db.products.toArray(), rows, await db.movements.toArray(), await db.sales.toArray());
    expect(stats.totalRevenue).toBe(515);
    expect(stats.totalMargin).toBe(275);
    expect((await db.sales.get(freeSaleId))?.depositCents).toBe(0);
    expect((await db.sales.get(reservedSaleId))?.depositCents).toBe(5_000);

    await voidSale(reservedSaleId);
    expect((await db.reservations.get(reservationId))?.status).toBe("active");
    expect((await db.products.get(product.id))?.status).toBe("reserve");
    expect(stockOf(product, await db.movements.toArray()).available).toBe(1);
    const afterVoid = buildStats(
      await db.products.toArray(),
      buildRows(await db.products.toArray(), await db.movements.toArray()),
      await db.movements.toArray(),
      await db.sales.toArray(),
    );
    expect(afterVoid.totalRevenue).toBe(265);

    const backup = await exportBackup();
    await db.delete();
    await db.open();
    await importBackup(backup);
    const restored = await db.products.get(product.id);
    expect(restored?.status).toBe("reserve");
    expect(await db.sales.count()).toBe(2);
    expect((await db.reservations.get(reservationId))?.depositCents).toBe(5_000);
    expect(await db.restorationCosts.count()).toBe(1);
    expect(stockOf(restored!, await db.movements.toArray()).available).toBe(1);
  });

  it("refuse une référence déjà utilisée et retire l’état restauration si le coût est annulé", async () => {
    await expect(
      createProductFromChat({
        name: "Autre table",
        reference: "tbl-001",
        purchasePrice: 10,
        salePrice: 20,
        initialStock: 1,
      }),
    ).rejects.toThrow("référence");
    const costId = await addRestorationCost({
      productId: product.id,
      kind: "materiaux",
      date: "2026-10-01T12:00:00.000Z",
      description: "Cire",
      amount: 12,
    });
    await voidRestorationCost(costId);
    expect((await db.products.get(product.id))?.status).toBe("en_stock");
    expect((await db.restorationCosts.get(costId))?.voidedAt).toBeTruthy();
  });
});
