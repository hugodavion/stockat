import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db, ensureSettings } from "@/lib/db";
import {
  cancelInventorySession,
  completeInventorySession,
  recordInventoryCount,
  startInventorySession,
} from "@/lib/inventorySessions";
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
  initialStock: 2,
  alertThreshold: 0,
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

describe("inventaire guidé", () => {
  it("écrit un mouvement d’écart une fois le comptage validé", async () => {
    const sessionId = await startInventorySession({
      label: "Boutique",
      productIds: [product.id],
    });
    await recordInventoryCount(sessionId, product.id, 1, "Manque une pièce");
    await completeInventorySession(sessionId);
    const movements = await db.movements.toArray();
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({
      type: "sortie",
      reason: "inventaire",
      quantity: 1,
      inventorySessionId: sessionId,
    });
    expect(stockOf(product, movements).available).toBe(1);
  });

  it("n’écrit rien si la session est abandonnée", async () => {
    const sessionId = await startInventorySession({
      label: "Boutique",
      productIds: [product.id],
    });
    await cancelInventorySession(sessionId);
    expect(await db.movements.count()).toBe(0);
    expect((await db.inventorySessions.get(sessionId))?.status).toBe("cancelled");
  });
});
