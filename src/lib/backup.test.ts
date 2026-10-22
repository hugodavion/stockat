import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { exportBackup, importBackup } from "@/lib/backup";
import { db, ensureSettings } from "@/lib/db";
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

describe("sauvegardes", () => {
  it("exporte un instantané transactionnel v4 restaurable", async () => {
    const backup = await exportBackup();
    expect(backup.version).toBe(4);
    await db.products.clear();
    await importBackup(backup);
    expect(await db.products.get(product.id)).toMatchObject({
      reference: "TBL-001",
      referenceNormalized: "tbl-001",
    });
  });

  it("importe encore les sauvegardes v1 à v3", async () => {
    for (const version of [1, 2, 3] as const) {
      const backup = await exportBackup();
      const legacy = {
        version,
        exportedAt: backup.exportedAt,
        settings: backup.settings,
        products: backup.products,
        parties: backup.parties,
        movements: backup.movements,
      };
      await importBackup(legacy);
      expect(await db.products.get(product.id)).toMatchObject({ reference: "TBL-001" });
    }
  });

  it("refuse un mouvement orphelin sans modifier le registre", async () => {
    const invalid = {
      version: 3,
      exportedAt: new Date().toISOString(),
      settings: undefined,
      products: [],
      parties: [],
      movements: [
        {
          id: "m1",
          productId: "absent",
          type: "sortie",
          reason: "vente",
          quantity: 1,
          unitPrice: 100,
          unitPriceCents: 10_000,
          unitCostCents: 5_000,
          vatRate: 20,
          date: new Date().toISOString(),
        },
      ],
    };
    await expect(importBackup(invalid)).rejects.toThrow("mouvement");
    expect(await db.products.count()).toBe(1);
  });

  it("refuse les références en double", async () => {
    const backup = await exportBackup();
    backup.products.push({ ...backup.products[0], id: "p2", reference: "tbl-001" });
    await expect(importBackup(backup)).rejects.toThrow("double");
    expect(await db.products.count()).toBe(1);
  });
});
