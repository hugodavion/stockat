// @vitest-environment node
import { describe, expect, it } from "vitest";
import { belowNetWarning, commissionCents, consignmentState, owedCents, saleOwedCents, shopMoney, shopSale } from "@/lib/consignment";
import type { Movement, Product } from "@/lib/types";

const piece = (consignment: Product["consignment"]): Product => ({
  id: "p1",
  reference: "ARM-001",
  name: "Armoire",
  description: "",
  category: "Armoire",
  purchasePrice: 0,
  salePrice: 250,
  initialStock: 0,
  alertThreshold: 0,
  photo: null,
  notes: "",
  status: "en_stock",
  archived: 0,
  createdAt: "2026-11-01T10:00:00.000Z",
  updatedAt: "2026-11-01T10:00:00.000Z",
  consignment,
});

const sale = (extra: Partial<Movement> = {}): Movement => ({
  id: "m1",
  productId: "p1",
  type: "sortie",
  reason: "vente",
  quantity: 1,
  unitPrice: 250,
  unitPriceCents: 25000,
  unitCost: 0,
  unitCostCents: 0,
  date: "2026-11-20T10:00:00.000Z",
  party: "",
  note: "",
  createdAt: "2026-11-20T10:00:00.000Z",
  updatedAt: "2026-11-20T10:00:00.000Z",
  ...extra,
});

const terms = { partyId: "d1", depositId: "dep1" };
const now = new Date("2026-12-03T12:00:00");

describe("commission du depot-vente", () => {
  it("prend un pourcentage du prix paye", () => {
    expect(commissionCents({ commissionPercent: 30 }, 25000)).toBe(7500);
    expect(owedCents({ commissionPercent: 30 }, 25000)).toBe(17500);
  });

  it("partage la remise sous le net promis", () => {
    expect(commissionCents({ netCents: 20000 }, 15000)).toBe(0);
    expect(owedCents({ netCents: 20000 }, 15000)).toBe(15000);
    expect(commissionCents({ netCents: 20000 }, 26000)).toBe(6000);
  });

  it("paie le net garanti meme a perte", () => {
    expect(commissionCents({ netCents: 20000, netGuaranteed: true }, 15000)).toBe(-5000);
    expect(owedCents({ netCents: 20000, netGuaranteed: true }, 15000)).toBe(20000);
  });

  it("ne garde que la commission comme part de la boutique", () => {
    const shop = shopSale(sale({ consignmentCommissionCents: 7500, unitCostCents: 999 }));
    expect(shop.unitPriceCents).toBe(7500);
    expect(shop.unitPrice).toBe(75);
    expect(shop.unitCostCents).toBe(0);
    const normal = sale();
    expect(shopSale(normal)).toBe(normal);
  });

  it("donne l'etat de chaque meuble", () => {
    expect(consignmentState(piece(undefined), [], now)).toBeNull();
    expect(consignmentState(piece({ ...terms, commissionPercent: 30 }), [], now)).toBe("en_depot");
    expect(consignmentState(piece({ ...terms, commissionPercent: 30, endDate: "2026-12-01" }), [], now)).toBe("echu");
    const sold = [sale({ consignmentCommissionCents: 7500 })];
    expect(consignmentState(piece({ ...terms, commissionPercent: 30 }), sold, now)).toBe("a_reverser");
    expect(consignmentState(piece({ ...terms, commissionPercent: 30, paidAt: "2026-11-25T10:00:00.000Z" }), sold, now)).toBe("reverse");
    expect(consignmentState(piece({ ...terms, commissionPercent: 30, returnedAt: "2026-11-25T10:00:00.000Z" }), [], now)).toBe("rendu");
    // A voided sale does not count: the piece is back on consignment.
    expect(consignmentState(piece({ ...terms, commissionPercent: 30 }), [sale({ voidedAt: "2026-11-21T10:00:00.000Z" })], now)).toBe("en_depot");
  });

  it("calcule ce qui est du au deposant pour la vente", () => {
    const product = piece({ ...terms, commissionPercent: 30 });
    expect(saleOwedCents(product, [])).toBe(0);
    expect(saleOwedCents(product, [sale({ consignmentCommissionCents: 7500 })])).toBe(17500);
  });

  it("compte la TVA de la part du deposant dans une boutique aux prix HT", () => {
    // 250 HT = 300 TTC paid; 30 % commission = 90 TTC (75 HT); the depositor gets 210.
    const ht = sale({ pricesAreTtc: 0, vatRate: 20, consignmentCommissionCents: 9000 });
    const money = shopMoney(ht);
    expect(money.ttc).toBe(90);
    expect(money.ht).toBe(75);
    expect(saleOwedCents(piece({ ...terms, commissionPercent: 30 }), [ht])).toBe(21000);
  });

  it("donne le montant de la boutique pour une vente ordinaire", () => {
    expect(shopMoney(sale({ vatRate: 20 })).ttc).toBe(250);
  });

  it("avertit sous le net promis en disant qui paie la difference", () => {
    expect(belowNetWarning({ commissionPercent: 30 }, 1000)).toBe("");
    expect(belowNetWarning({ netCents: 30000 }, 30000)).toBe("");
    expect(belowNetWarning({ netCents: 30000 }, 28000)).toContain("le déposant reçoit le prix payé");
    expect(belowNetWarning({ netCents: 30000, netGuaranteed: true }, 28000)).toContain("la boutique paie la différence");
  });
});
