import { describe, expect, it } from "vitest";
import { splitMoney, splitMovementMoney } from "@/lib/vat";
import type { Movement } from "@/lib/types";

describe("TVA", () => {
  it("arrondit HT, TVA et TTC au centime", () => {
    const result = splitMoney(10, {
      id: "main",
      businessName: "",
      ownerName: "",
      address: "",
      phone: "",
      siret: "",
      theme: "terre",
      vatRate: 20,
      pricesAreTtc: 1,
      exampleLoaded: 0,
      onboarded: 1,
    });
    expect(result).toMatchObject({ ht: 8.33, vat: 1.67, ttc: 10 });
    expect(result.ht + result.vat).toBe(result.ttc);
  });

  it("utilise le taux historique du mouvement", () => {
    const movement = {
      unitPrice: 120,
      unitPriceCents: 12_000,
      quantity: 1,
      vatRate: 20,
      pricesAreTtc: 1,
    } as Movement;
    expect(splitMovementMoney(movement)).toMatchObject({ ht: 100, vat: 20, ttc: 120 });
  });
});
