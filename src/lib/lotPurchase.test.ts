import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db, ensureSettings } from "@/lib/db";
import { saveLotPurchase, type SaveLotPurchaseInput } from "@/lib/lotPurchase";
import { saveMovement } from "@/lib/movements";
import { exportBackup, importBackup } from "@/lib/backup";
import type { Product } from "@/lib/types";

const table: Product = {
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

const base: SaveLotPurchaseInput = {
  date: "2026-11-20T12:00:00.000Z",
  party: "M. Durand",
  sellerId: { documentType: "Carte d'identité", documentNumber: "AB123", documentDate: "2020-01-01", documentAuthority: "Préfecture" },
  paymentMethod: "especes",
  total: 600,
  lines: [
    { name: "Armoire", category: "Armoire", salePrice: 300, quantity: 1 },
    { name: "Chaise", category: "Chaise", salePrice: 100, quantity: 1 },
    { name: "Commode", category: "Commode", salePrice: 200, quantity: 1 },
  ],
};

beforeEach(async () => {
  await db.delete();
  await db.open();
  await ensureSettings();
  await db.products.add(table);
});

afterAll(async () => {
  await db.delete();
});

describe("achat en lot", () => {
  it("cree une fiche et un achat par objet", async () => {
    const lotId = await saveLotPurchase(base);
    const purchases = (await db.movements.toArray()).sort((a, b) => a.registerNumber! - b.registerNumber!);
    expect(purchases.map((move) => move.unitPriceCents)).toEqual([30000, 10000, 20000]);
    expect(purchases.every((move) => move.type === "entree" && move.reason === "achat" && move.lotId === lotId)).toBe(true);
    expect(purchases.every((move) => move.party === "M. Durand" && move.sellerId?.documentNumber === "AB123")).toBe(true);
    expect(purchases.every((move) => move.paymentMethod === "especes" && move.date === base.date)).toBe(true);
    const created = await db.products.where("id").anyOf(purchases.map((move) => move.productId)).toArray();
    expect(created.map((item) => item.name).sort()).toEqual(["Armoire", "Chaise", "Commode"]);
    expect(created.every((item) => item.initialStock === 0 && item.status === "en_stock")).toBe(true);
  });

  it("numerote et reference chaque objet a la suite", async () => {
    await db.movements.add({
      id: "old", productId: "p1", type: "entree", reason: "achat", quantity: 1, unitPrice: 100,
      date: "2026-01-01T00:00:00.000Z", party: "", note: "", createdAt: "2026-01-01T00:00:00.000Z", registerNumber: 4,
    });
    await saveLotPurchase({
      ...base,
      total: 100,
      lines: [
        { name: "Table basse", category: "Table", salePrice: 0, quantity: 1 },
        { name: "Table ronde", category: "Table", salePrice: 0, quantity: 1 },
      ],
    });
    const lot = (await db.movements.toArray()).filter((move) => move.lotId);
    expect(lot.map((move) => move.registerNumber).sort()).toEqual([5, 6]);
    const refs = (await db.products.toArray()).map((item) => item.reference).sort();
    expect(refs).toEqual(["TBL-001", "TBL-002", "TBL-003"]);
  });

  it("accepte un lot gratuit", async () => {
    await saveLotPurchase({ ...base, total: 0 });
    expect((await db.movements.toArray()).map((move) => move.unitPriceCents)).toEqual([0, 0, 0]);
  });

  it("garde les prix ajustes a la main", async () => {
    await saveLotPurchase({
      ...base,
      lines: [
        { name: "Armoire", category: "Armoire", salePrice: 300, quantity: 1, unitCost: 50 },
        { name: "Buffet", category: "Buffet", salePrice: 100, quantity: 1, unitCost: 550 },
      ],
    });
    expect((await db.movements.toArray()).map((move) => move.unitPriceCents).sort()).toEqual([5000, 55000]);
  });

  it("refuse des prix ajustes qui ne font pas le total, sans rien enregistrer", async () => {
    await expect(
      saveLotPurchase({
        ...base,
        lines: [
          { name: "Armoire", category: "Armoire", salePrice: 300, quantity: 1, unitCost: 50 },
          { name: "Buffet", category: "Buffet", salePrice: 100, quantity: 1, unitCost: 500 },
        ],
      }),
    ).rejects.toThrow("La somme des prix d’achat doit faire exactement le prix total.");
    expect(await db.products.count()).toBe(1);
    expect(await db.movements.count()).toBe(0);
  });

  it("refuse un lot vide ou un objet sans nom", async () => {
    await expect(saveLotPurchase({ ...base, lines: [] })).rejects.toThrow("Ajoutez au moins un objet.");
    await expect(
      saveLotPurchase({ ...base, lines: [{ name: "  ", category: "Table", salePrice: 0, quantity: 1 }] }),
    ).rejects.toThrow("Chaque objet doit avoir un nom.");
    await expect(
      saveLotPurchase({ ...base, lines: [{ name: "Table", category: "Table", salePrice: 0, quantity: 0 }] }),
    ).rejects.toThrow("Chaque quantité doit être un entier supérieur à zéro.");
  });

  it("garde l'objet corrige dans son lot", async () => {
    await saveLotPurchase(base);
    const chair = (await db.movements.toArray()).find((movement) => movement.productName === "Chaise")!;
    await saveMovement({
      editingId: chair.id,
      productId: chair.productId,
      type: "entree",
      reason: "achat",
      quantity: 1,
      unitPrice: 120,
      date: chair.date,
      party: "M. Durand",
      note: "",
      sellerId: chair.sellerId,
    });
    const active = (await db.movements.toArray()).filter((movement) => !movement.voidedAt && movement.lotId);
    expect(active).toHaveLength(3);
    expect(new Set(active.map((movement) => movement.lotId)).size).toBe(1);
  });

  it("reste restaurable depuis une sauvegarde", async () => {
    await saveLotPurchase(base);
    await importBackup(await exportBackup());
    const lot = (await db.movements.toArray()).filter((movement) => movement.lotId);
    expect(lot).toHaveLength(3);
    expect(lot[0]).toMatchObject({ vatRate: 20, pricesAreTtc: 1 });
  });
});
