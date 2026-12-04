import { describe, expect, it } from "vitest";
import { marginModeOf, pickMargin, saleMargins } from "@/lib/margin";
import { withSettings } from "@/lib/settings";
import { buildRows, buildStats, stockOf } from "@/lib/stock";
import type { Movement, Product } from "@/lib/types";

function sale(partial: Partial<Movement> = {}): Movement {
  return {
    id: crypto.randomUUID(),
    productId: "p1",
    type: "sortie",
    reason: "vente",
    quantity: 1,
    unitPrice: 120,
    vatRate: 20,
    pricesAreTtc: 1,
    date: new Date().toISOString(),
    party: "",
    note: "",
    createdAt: new Date().toISOString(),
    ...partial,
  };
}

describe("marges", () => {
  it("calcule les trois lectures pour une vente TTC", () => {
    // Vente 120 TTC (100 HT), achat 60.
    const m = saleMargins(sale(), 60);
    expect(m.ttc).toBe(60);
    expect(m.ht).toBe(40);
    // TVA sur marge : 60 x 20 / 120 = 10 -> marge nette 50.
    expect(m.vatDueOnMargin).toBe(10);
    expect(m.vatOnMargin).toBe(50);
    expect(m.entered).toBe(60);
  });

  it("ne compte pas de TVA sur une marge negative", () => {
    const m = saleMargins(sale({ unitPrice: 50 }), 60);
    expect(m.vatDueOnMargin).toBe(0);
    expect(m.vatOnMargin).toBe(-10);
  });

  it("garde le calcul historique tant qu'aucun mode n'est choisi", () => {
    const product: Product = {
      id: "p1",
      reference: "A",
      name: "A",
      description: "",
      category: "Autre",
      purchasePrice: 60,
      salePrice: 120,
      initialStock: 1,
      alertThreshold: 0,
      photo: null,
      notes: "",
      status: "en_stock",
      archived: 0,
      createdAt: "",
      updatedAt: "",
    };
    const moves = [sale({ pricesAreTtc: 0, unitPrice: 100 })];
    const stats = buildStats([product], buildRows([product], moves), moves);
    // Prix saisi HT : historique = 100 - 60.
    expect(stats.monthMargin).toBe(40);
    expect(stats.margins?.month.ttc).toBe(60);
    const chosen = buildStats([product], buildRows([product], moves), moves, [], "tva-marge");
    expect(chosen.monthMargin).toBe(50);
  });

  it("deduit le mode par defaut des prix saisis", () => {
    expect(marginModeOf(withSettings())).toBe("ttc");
    expect(marginModeOf(withSettings({ pricesAreTtc: 0 }))).toBe("ht");
    expect(marginModeOf(withSettings({ marginMode: "tva-marge" }))).toBe("tva-marge");
    expect(withSettings({ marginMode: "n'importe quoi" as never }).marginMode).toBeUndefined();
    expect(pickMargin(saleMargins(sale(), 60), undefined)).toBe(60);
  });
});

describe("calcul du stock en un passage", () => {
  it("donne exactement le meme stock que l'ancien calcul article par article", () => {
    const products: Product[] = Array.from({ length: 40 }, (_, i) => ({
      id: `p${i}`,
      reference: `R${i}`,
      name: `N${i}`,
      description: "",
      category: "Autre",
      purchasePrice: 10,
      salePrice: 20,
      initialStock: i % 4,
      alertThreshold: 1,
      photo: null,
      notes: "",
      status: "en_stock",
      archived: 0,
      createdAt: "",
      updatedAt: "",
    }));
    let seed = 7;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed % n;
    };
    const moves: Movement[] = Array.from({ length: 2000 }, () =>
      sale({
        productId: `p${rand(45)}`,
        type: rand(2) ? "entree" : "sortie",
        reason: rand(2) ? "vente" : "achat",
        quantity: 1 + rand(3),
        voidedAt: rand(10) === 0 ? new Date().toISOString() : undefined,
      }),
    );
    const rows = buildRows(products, moves);
    for (const row of rows) {
      const old = stockOf(row, moves);
      expect([row.entries, row.exits, row.available]).toEqual([old.entries, old.exits, old.available]);
    }
  });

  describe("TVA par article", () => {
    const marginShop = { vatMarginScheme: true };
    // Sold 240 TTC at 20 % (200 HT); bought 120 TTC from a pro (100 HT), restoration 10.
    const normalLine = () =>
      sale({ unitPrice: 240, vatScheme: "normale", purchaseUnitCostCents: 12_000, restorationUnitCostCents: 1_000 });

    it("retire la TVA du prix d'achat d'une ligne à TVA normale dans une boutique au régime de la marge", () => {
      const m = saleMargins(normalLine(), 130, marginShop);
      expect(m.ht).toBe(90);
      expect(m.vatDueOnMargin).toBe(0);
      expect(m.vatOnMargin).toBe(90);
      expect(m.ttc).toBe(110);
    });

    it("ne change rien dans une boutique au régime normal", () => {
      expect(saleMargins(normalLine(), 130).ht).toBe(70);
      expect(saleMargins(normalLine(), 130, {}).ht).toBe(70);
    });

    it("garde le calcul sur la marge pour une ligne au régime de la marge", () => {
      const m = saleMargins(sale({ vatScheme: "marge" }), 60, marginShop);
      expect(m.vatDueOnMargin).toBe(10);
      expect(m.vatOnMargin).toBe(50);
    });
  });
});
