import { describe, expect, it } from "vitest";
import { deliveryOf, settlementOf } from "@/lib/settlement";

describe("règlement d’une vente", () => {
  it("déduit l’acompte du reste à encaisser sans le retirer du total", () => {
    const result = settlementOf(26_500, 5_000);
    expect(result).toEqual({ dueCents: 26_500, depositCents: 5_000, balanceCents: 21_500 });
  });

  it("signale un trop-perçu quand l’acompte dépasse le bon", () => {
    expect(settlementOf(4_000, 5_000).balanceCents).toBe(-1_000);
  });

  it("ajoute la livraison au TTC et l’ignore si la vente est annulée", () => {
    expect(deliveryOf({ deliveryFeeCents: 1_500, status: "active" }, { vatRate: 20, pricesAreTtc: 1 })).toMatchObject({
      entered: 15,
      ttc: 15,
    });
    expect(deliveryOf({ deliveryFeeCents: 1_500, status: "voided" }).ttc).toBe(0);
  });

  it("taxe la livraison au taux figé sur la vente", () => {
    expect(deliveryOf({ deliveryFeeCents: 1_200, status: "active", deliveryVatRate: 20 }, { vatRate: 10, pricesAreTtc: 1 }).vat).toBe(2);
    expect(deliveryOf({ deliveryFeeCents: 1_100, status: "active" }, { vatRate: 10, pricesAreTtc: 1 }).vat).toBe(1);
    expect(
      deliveryOf({ deliveryFeeCents: 1_200, status: "active", deliveryVatRate: 20 }, { vatRate: 20, pricesAreTtc: 1 }, { vatExempt: true }),
    ).toMatchObject({ ht: 12, vat: 0, ttc: 12 });
  });
});