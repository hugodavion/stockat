import { describe, expect, it } from "vitest";
import { collectedVat, lineScheme, rateLabel, parseVatChoice, productPriceSettings, saleVat, splitMoney, splitMovementMoney, vatChoiceLabel, vatChoiceOf, vatFieldsOf } from "@/lib/vat";
import { withSettings } from "@/lib/settings";
import type { Movement } from "@/lib/types";

describe("TVA", () => {
  it("arrondit HT, TVA et TTC au centime", () => {
    const result = splitMoney(10, withSettings({ vatRate: 20, pricesAreTtc: 1, onboarded: 1 }));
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

describe("TVA par article", () => {
  const marginShop = withSettings({ vatRate: 20, vatMarginScheme: true });
  const normalShop = withSettings({ vatRate: 20 });

  it("lit le régime d'une ligne", () => {
    expect(lineScheme({}, { vatMarginScheme: true })).toBe("marge");
    expect(lineScheme({}, {})).toBe("normale");
    expect(lineScheme({ vatScheme: "normale" }, { vatMarginScheme: true })).toBe("normale");
    expect(lineScheme({ vatScheme: "normale" }, { vatExempt: true })).toBe("franchise");
  });

  it("fige le taux et le régime de l'article à la vente", () => {
    // Bought new from a pro in a margin-scheme shop: the purchase VAT is recoverable.
    expect(saleVat({ vatScheme: "normale", vatRate: 10 }, marginShop)).toEqual({
      vatRate: 10,
      vatScheme: "normale",
      purchaseVatRecoverable: true,
    });
    expect(saleVat({ vatScheme: "normale", vatRate: 10 }, normalShop)).toEqual({ vatRate: 10, vatScheme: "normale" });
    expect(
      saleVat(
        { vatScheme: "normale", vatRate: 10, consignment: { partyId: "p", depositId: "d", commissionPercent: 30 } },
        marginShop,
      ),
    ).toEqual({ vatRate: 20, vatScheme: "marge" });
    expect(saleVat({}, marginShop)).toEqual({ vatRate: 20, vatScheme: "marge" });
    expect(saleVat({ vatScheme: "marge" }, normalShop)).toEqual({ vatRate: 20, vatScheme: "normale" });
    expect(saleVat({ vatScheme: "normale", vatRate: 10 }, withSettings({ vatExempt: true, vatRate: 0 }))).toEqual({
      vatRate: 0,
      vatScheme: "normale",
    });
  });

  it("calcule le TTC au taux de l'article", () => {
    const settings = productPriceSettings({ vatScheme: "normale", vatRate: 10 }, withSettings({ vatRate: 20, pricesAreTtc: 0 }));
    expect(splitMoney(100, settings).ttc).toBe(110);
  });

  it("traduit le choix de la fiche", () => {
    for (const product of [{}, { vatScheme: "marge" as const }, { vatScheme: "normale" as const, vatRate: 5.5 }]) {
      expect(vatFieldsOf(vatChoiceOf(product))).toEqual(product);
    }
    expect(vatChoiceLabel({ vatScheme: "normale", vatRate: 5.5 })).toBe("5,5 %");
    expect(vatChoiceLabel({})).toBe("Boutique");
    expect(vatChoiceLabel({ vatScheme: "marge" })).toBe("Marge");
    expect(parseVatChoice("5,5 %")).toEqual({ vatScheme: "normale", vatRate: 5.5 });
    expect(parseVatChoice("5.5")).toEqual({ vatScheme: "normale", vatRate: 5.5 });
    expect(parseVatChoice(" Marge ")).toEqual({ vatScheme: "marge" });
    // The labels of the article form, typed by hand in the sheet.
    expect(parseVatChoice("TVA normale 10 %")).toEqual({ vatScheme: "normale", vatRate: 10 });
    expect(parseVatChoice("TVA 20%")).toEqual({ vatScheme: "normale", vatRate: 20 });
    expect(parseVatChoice("Comme la boutique")).toEqual({});
    expect(parseVatChoice("Régime de la marge")).toEqual({ vatScheme: "marge" });
    expect(parseVatChoice("TVA normale")).toBeUndefined();
    expect(parseVatChoice("boutique")).toEqual({});
    expect(parseVatChoice("abc")).toBeUndefined();
  });

  it("ne compte comme TVA collectée que les lignes à TVA normale", () => {
    const base = { quantity: 1, unitPrice: 110, unitPriceCents: 11_000, pricesAreTtc: 1 as const };
    expect(collectedVat({ ...base, vatRate: 20, vatScheme: "marge" } as Movement, { vatMarginScheme: true })).toEqual({ vat: 0, rate: null });
    expect(collectedVat({ ...base, vatRate: 10, vatScheme: "normale" } as Movement, { vatMarginScheme: true })).toEqual({ vat: 10, rate: 10 });
    expect(collectedVat({ ...base, unitPrice: 120, unitPriceCents: 12_000, vatRate: 20 } as Movement, {})).toEqual({ vat: 20, rate: 20 });
    expect(collectedVat({ ...base, vatRate: 20 } as Movement, { vatMarginScheme: true })).toEqual({ vat: 0, rate: null });
  });

  it("écrit les taux avec une virgule", () => {
    expect(rateLabel(5.5)).toBe("5,5 %");
    expect(rateLabel(20)).toBe("20 %");
  });
});
