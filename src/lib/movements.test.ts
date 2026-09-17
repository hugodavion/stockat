import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db, ensureSettings } from "@/lib/db";
import { saveMovement, voidMovement } from "@/lib/movements";
import { stockOf } from "@/lib/stock";
import type { Product } from "@/lib/types";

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
  alertThreshold: 1,
  photo: null,
  notes: "",
  status: "en_stock",
  archived: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

beforeEach(async () => {
  await db.delete();
  await db.open();
  await ensureSettings();
  await db.products.add(product);
});

afterAll(async () => {
  await db.delete();
});

describe("service des mouvements", () => {
  it("fige coût, TVA, article et numéro de bon dans une transaction", async () => {
    const id = await saveMovement({
      productId: product.id,
      type: "sortie",
      reason: "vente",
      quantity: 1,
      unitPrice: 250,
      date: "2026-09-17T12:00:00.000Z",
      party: "Mme Martin",
      note: "",
    });
    const sale = await db.movements.get(id);
    expect(sale).toMatchObject({
      unitPriceCents: 25_000,
      unitCostCents: 10_000,
      vatRate: 20,
      productReference: "TBL-001",
      productName: "Table",
      receiptNumber: "INV-2026-000001",
      migrationQuality: "exact",
    });
    expect(await db.parties.count()).toBe(1);
  });

  it("refuse une sortie supérieure au stock", async () => {
    await expect(
      saveMovement({
        productId: product.id,
        type: "sortie",
        reason: "vente",
        quantity: 2,
        unitPrice: 250,
        date: "2026-09-17T12:00:00.000Z",
        party: "",
        note: "",
      }),
    ).rejects.toThrow("Stock insuffisant");
    expect(await db.movements.count()).toBe(0);
  });

  it("annule sans supprimer et restaure le stock", async () => {
    const id = await saveMovement({
      productId: product.id,
      type: "sortie",
      reason: "vente",
      quantity: 1,
      unitPrice: 250,
      date: "2026-09-17T12:00:00.000Z",
      party: "",
      note: "",
    });
    await voidMovement(id);
    const movements = await db.movements.toArray();
    expect(movements).toHaveLength(1);
    expect(movements[0].voidedAt).toBeTruthy();
    expect(stockOf(product, movements).available).toBe(1);
  });
});
