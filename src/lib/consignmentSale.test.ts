import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db, ensureSettings } from "@/lib/db";
import { recordPayout, saveDeposit } from "@/lib/deposits";
import { saleMargins } from "@/lib/margin";
import { buildReceiptsBook } from "@/lib/receiptsBook";
import { saveSale, voidSale } from "@/lib/sales";
import { saleCost, saleRevenue } from "@/lib/stock";
import { consignmentState } from "@/lib/consignment";
import type { Product } from "@/lib/types";

const owned: Product = {
  id: "own",
  reference: "CHS-001",
  referenceNormalized: "chs-001",
  name: "Chaise",
  description: "",
  category: "Chaise",
  purchasePrice: 40,
  salePrice: 100,
  initialStock: 1,
  alertThreshold: 0,
  photo: null,
  notes: "",
  status: "en_stock",
  archived: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const now = new Date("2026-12-03T12:00:00");

async function deposit(lines: { name: string; salePrice: number }[]) {
  await saveDeposit({
    date: "2026-11-20T12:00:00.000Z",
    party: "Mme Petit",
    lines: lines.map((line) => ({ ...line, category: "Autre", commissionPercent: 30 })),
  });
  const products = await db.products.toArray();
  return (name: string) => products.find((item) => item.name === name)!;
}

const sell = (lines: { productId: string; unitPrice: number }[], deliveryFee = 0) =>
  saveSale({
    lines: lines.map((line) => ({ ...line, quantity: 1 })),
    date: "2026-11-25T12:00:00.000Z",
    paymentMethod: "especes",
    deliveryStatus: deliveryFee ? "a_planifier" : "non_requise",
    deliveryFee,
  });

beforeEach(async () => {
  await db.delete();
  await db.open();
  await ensureSettings();
  await db.products.add(owned);
});

afterAll(async () => {
  await db.delete();
});

describe("vente d'un meuble en depot", () => {
  it("ne compte que la commission en recette et en marge", async () => {
    const piece = await deposit([{ name: "Armoire", salePrice: 250 }]);
    await sell([{ productId: piece("Armoire").id, unitPrice: 250 }, { productId: owned.id, unitPrice: 100 }], 20);
    const movements = await db.movements.toArray();
    const consigned = movements.find((move) => move.productId === piece("Armoire").id && move.reason === "vente")!;
    expect(consigned.consignmentCommissionCents).toBe(7500);
    expect(consigned.unitPriceCents).toBe(25000);
    expect(saleRevenue(consigned)).toBe(75);
    const products = await db.products.toArray();
    const margins = saleMargins(consigned, saleCost(consigned, products));
    expect(margins.ttc).toBe(75);
    expect(margins.ht).toBeCloseTo(62.5, 2);
    const book = buildReceiptsBook({
      sales: await db.sales.toArray(),
      movements,
      reservations: [],
      products,
    });
    expect(book.map((line) => line.amountCents)).toEqual([7500 + 10000 + 2000]);
  });

  it("calcule la commission sur le prix de chaque ligne", async () => {
    const piece = await deposit([{ name: "Armoire", salePrice: 300 }, { name: "Commode", salePrice: 100 }]);
    // Global price 320 split 240 / 80 by the sale window.
    await sell([{ productId: piece("Armoire").id, unitPrice: 240 }, { productId: piece("Commode").id, unitPrice: 80 }]);
    const sales = (await db.movements.toArray()).filter((move) => move.reason === "vente");
    expect(sales.map((move) => move.consignmentCommissionCents).sort((a, b) => a! - b!)).toEqual([2400, 7200]);
  });

  it("refuse d'annuler une vente deja reversee au deposant", async () => {
    const piece = await deposit([{ name: "Armoire", salePrice: 250 }]);
    const saleId = await sell([{ productId: piece("Armoire").id, unitPrice: 250 }]);
    await recordPayout(piece("Armoire").id, 17500, "especes", now);
    await expect(voidSale(saleId)).rejects.toThrow("Le déposant a déjà été payé pour ce meuble : annulez d'abord le reversement.");
    expect((await db.sales.get(saleId))?.status).toBe("active");
  });

  it("remet le meuble en depot quand la vente est annulee avant le reversement", async () => {
    const piece = await deposit([{ name: "Armoire", salePrice: 250 }]);
    const saleId = await sell([{ productId: piece("Armoire").id, unitPrice: 250 }]);
    await voidSale(saleId);
    const product = (await db.products.get(piece("Armoire").id))!;
    expect(consignmentState(product, await db.movements.toArray(), now)).toBe("en_depot");
  });

  it("calcule la commission sur le prix TTC dans une boutique aux prix HT", async () => {
    await db.settings.update("main", { pricesAreTtc: 0, vatRate: 20 });
    const piece = await deposit([{ name: "Armoire", salePrice: 250 }]);
    await sell([{ productId: piece("Armoire").id, unitPrice: 250 }]);
    const movements = await db.movements.toArray();
    const sold = movements.find((move) => move.reason === "vente")!;
    expect(sold.consignmentCommissionCents).toBe(9000);
    expect(saleRevenue(sold)).toBe(75);
    const book = buildReceiptsBook({ sales: await db.sales.toArray(), movements, reservations: [], products: await db.products.toArray() });
    expect(book.map((line) => line.amountCents)).toEqual([9000]);
  });
});
