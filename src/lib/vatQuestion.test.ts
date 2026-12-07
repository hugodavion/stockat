import { describe, expect, it } from "vitest";
import { needsVatQuestion, VAT_ANSWERS, vatAnswerSettings } from "@/lib/vatQuestion";

describe("question TVA posée une fois", () => {
  it("ne la pose qu'aux boutiques restées sur le réglage par défaut", () => {
    expect(needsVatQuestion({})).toBe(true);
    expect(needsVatQuestion(null)).toBe(false);
    expect(needsVatQuestion({ vatExempt: true })).toBe(false);
    expect(needsVatQuestion({ vatMarginScheme: true })).toBe(false);
    expect(needsVatQuestion({ vatAsked: 1 })).toBe(false);
  });

  it("règle la TVA comme l'écran des réglages", () => {
    expect(vatAnswerSettings("franchise")).toEqual({ vatExempt: true, vatRate: 0, vatMarginScheme: false, vatAsked: 1 });
    expect(vatAnswerSettings("normale")).toEqual({ vatExempt: false, vatMarginScheme: false, vatAsked: 1 });
    expect(vatAnswerSettings("marge")).toEqual({ vatExempt: false, vatMarginScheme: true, marginMode: "tva-marge", vatAsked: 1 });
    expect(VAT_ANSWERS.map((item) => item.label)).toEqual([
      "Non, TVA non applicable (franchise)",
      "Oui, TVA normale",
      "Oui, régime de la marge (occasion)",
    ]);
  });
});
