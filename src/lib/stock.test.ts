import { describe, expect, it } from "vitest";
import { buildRows, buildStats, deliveryLine, stockOf } from "@/lib/stock";
import type { Movement, Product } from "@/lib/types";

const product: Product = {
  id: "p1",
  reference: "TBL-001",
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

function movement(partial: Partial<Movement>): Movement {
  return {
    id: crypto.randomUUID(),
    productId: product.id,
    type: "sortie",
    reason: "vente",
    quantity: 1,
    unitPrice: 250,
    date: new Date().toISOString(),
    party: "",
    note: "",
    createdAt: new Date().toISOString(),
    ...partial,
  };
}

describe("stock", () => {
  it("ignore un mouvement annulé", () => {
    expect(stockOf(product, [movement({ voidedAt: new Date().toISOString() })]).available).toBe(1);
  });

  it("inclut la rupture dans les alertes de seuil", () => {
    const rows = buildRows([product], [movement({})]);
    expect(rows[0]).toMatchObject({ available: 0, isOut: true, isAlert: true });
  });

  it("conserve la marge historique quand le prix produit change", () => {
    const sale = movement({ unitCost: 100, unitCostCents: 10_000, unitPriceCents: 25_000 });
    const changedProduct = { ...product, purchasePrice: 220 };
    const rows = buildRows([changedProduct], [sale]);
    const stats = buildStats([changedProduct], rows, [sale]);
    expect(stats.totalRevenue).toBe(250);
    expect(stats.totalMargin).toBe(150);
  });

  it("conserve la marge d'un article archivé", () => {
    const archived = { ...product, archived: 1 as const };
    const sale = movement({ unitCostCents: 10_000, unitPriceCents: 25_000 });
    const stats = buildStats([archived], buildRows([archived], [sale]), [sale]);
    expect(stats.totalMargin).toBe(150);
  });
});

describe("ligne Livraison du chiffre d'affaires", () => {
  // 12 € TTC of delivery at 20 %: 10 € HT.
  const sale = { deliveryFeeCents: 1_200, status: "active" as const, deliveryVatRate: 20 };

  it("montre la même marge que celle comptée dans le total", () => {
    expect(deliveryLine(sale, undefined, "tva-marge")).toEqual({ entered: 12, ttc: 12, margin: 10 });
    expect(deliveryLine(sale, undefined, "ht").margin).toBe(10);
    expect(deliveryLine(sale, undefined, "ttc").margin).toBe(12);
  });

  it("montre le TTC d'une livraison saisie HT", () => {
    expect(deliveryLine(sale, { vatRate: 20, pricesAreTtc: 0 }, "ht")).toEqual({ entered: 12, ttc: 14.4, margin: 12 });
  });
});
