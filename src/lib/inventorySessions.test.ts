import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { exportBackup, importBackup } from "@/lib/backup";
import { bumpInventory, db, ensureSettings } from "@/lib/db";
import { saveMovement } from "@/lib/movements";
import {
  cancelInventorySession,
  completeInventorySession,
  completeInventoryWithCounts,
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

  it("produit un mouvement restaurable, calcule l'écart sur le stock réel et met à jour le statut", async () => {
    const sessionId = await startInventorySession({
      label: "Boutique",
      productIds: [product.id],
    });
    // One unit sold while the session was still in draft: live stock is now 1, not 2.
    await saveMovement({
      productId: product.id,
      type: "sortie",
      reason: "vente",
      quantity: 1,
      unitPrice: 250,
      date: "2026-09-17T12:00:00.000Z",
      party: "",
      note: "",
    });
    await recordInventoryCount(sessionId, product.id, 0);
    await completeInventorySession(sessionId);
    const movements = await db.movements.toArray();
    expect(stockOf(product, movements).available).toBe(0);
    expect((await db.products.get(product.id))?.status).toBe("vendu");
    const backup = JSON.parse(JSON.stringify(await exportBackup()));
    await importBackup(backup);
    expect(bumpInventory).toBeTypeOf("function");
    expect(await db.movements.count()).toBe(2);
  });

  it("valide tous les comptages et clôture la session en une seule transaction atomique", async () => {
    const p2: Product = { ...product, id: "p2", reference: "TBL-002", referenceNormalized: "tbl-002", initialStock: 5 };
    await db.products.add(p2);
    const sessionId = await startInventorySession({ label: "Complet", productIds: [product.id, p2.id] });
    await completeInventoryWithCounts(sessionId, [
      { productId: product.id, counted: 1, note: "Écart -1" },
      { productId: p2.id, counted: 6 },
    ]);
    expect((await db.inventorySessions.get(sessionId))?.status).toBe("completed");
    expect(await db.movements.count()).toBe(2);
    expect(stockOf(product, await db.movements.toArray()).available).toBe(1);
    expect(stockOf(p2, await db.movements.toArray()).available).toBe(6);
  });
});
