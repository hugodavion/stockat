import { describe, expect, it } from "vitest";
import { CONSIGNMENT_MENTION, DELIVERY_LABEL, MARGIN_SCHEME_MENTION, paymentLabel, receiptNotes, receiptTotals, VAT_EXEMPT_MENTION } from "@/lib/receipt";
import type { Movement } from "@/lib/types";

describe("mentions du bon de vente", () => {
  it("ajoute la mention de franchise de TVA pour une micro-entreprise", () => {
    const notes = receiptNotes({ vatExempt: true }, [{ vatRate: 20 }]);
    expect(notes.vatExempt).toBe(true);
    expect(notes.notes).toEqual([VAT_EXEMPT_MENTION]);
  });

  it("deduit la franchise d'une vente a 0 % de TVA", () => {
    expect(receiptNotes(undefined, [{ vatRate: 0 }, { vatRate: 0 }]).vatExempt).toBe(true);
    expect(receiptNotes(undefined, [{ vatRate: 0 }, { vatRate: 20 }]).vatExempt).toBe(false);
  });

  it("garde la note TTC ou HT habituelle sinon", () => {
    expect(receiptNotes(undefined, [{ vatRate: 20, pricesAreTtc: 1 }]).notes).toEqual(["Les prix indiqués sont TTC."]);
    expect(receiptNotes(undefined, [{ vatRate: 20, pricesAreTtc: 0 }]).notes[0]).toContain("hors taxes");
  });

  it("masque la TVA et ajoute la mention des biens d'occasion au regime de la marge", () => {
    const notes = receiptNotes({ vatMarginScheme: true }, [{ vatRate: 20, pricesAreTtc: 1 }]);
    expect(notes.marginScheme).toBe(true);
    expect(notes.hideVat).toBe(true);
    expect(notes.notes[0]).toBe(MARGIN_SCHEME_MENTION);
    expect(MARGIN_SCHEME_MENTION).toContain("Régime particulier – Biens d'occasion");
  });

  it("donne la priorite a la franchise si les deux sont cochees", () => {
    const notes = receiptNotes({ vatExempt: true, vatMarginScheme: true }, [{ vatRate: 0 }]);
    expect(notes.marginScheme).toBe(false);
    expect(notes.notes).toEqual([VAT_EXEMPT_MENTION]);
  });

  it("affiche le detail HT et TVA au regime normal", () => {
    expect(receiptNotes(undefined, [{ vatRate: 20 }]).hideVat).toBe(false);
  });

  it("reprend le pied de page libre", () => {
    expect(receiptNotes({ receiptFooter: "  Garantie 3 mois.  " }, []).footer).toBe("Garantie 3 mois.");
  });

  it("affiche des libelles lisibles pour le paiement et la livraison", () => {
    expect(paymentLabel("especes")).toBe("Espèces");
    expect(paymentLabel("non_renseigne")).toBe("non renseigné");
    expect(DELIVERY_LABEL.a_planifier).toBe("à planifier");
  });
});

describe("bon de vente et depot-vente", () => {
  it("mentionne la vente pour le compte d'un deposant", () => {
    expect(receiptNotes(undefined, [{ vatRate: 20, consignmentCommissionCents: 7500 }]).notes).toContain(CONSIGNMENT_MENTION);
    expect(receiptNotes(undefined, [{ vatRate: 20 }]).notes).not.toContain(CONSIGNMENT_MENTION);
  });
});

describe("totaux du bon avec TVA par article", () => {
  const line = (euros: number, extra: Partial<Movement> = {}) =>
    ({ quantity: 1, unitPrice: euros, unitPriceCents: euros * 100, vatRate: 20, pricesAreTtc: 1, ...extra }) as Movement;
  const noDelivery = { ht: 0, vat: 0, ttc: 0, rate: 20 };

  it("ne change rien à un bon tout au régime de la marge", () => {
    const lines = [line(300), line(200, { vatScheme: "marge" })];
    const totals = receiptTotals({ vatMarginScheme: true }, lines, noDelivery);
    expect(totals).toMatchObject({ hideVat: true, mixed: false, ttc: 500 });
    expect(receiptNotes({ vatMarginScheme: true }, lines).notes).toContain(MARGIN_SCHEME_MENTION);
  });

  it("garde le détail habituel au régime normal", () => {
    const totals = receiptTotals(undefined, [line(120)], noDelivery);
    expect(totals).toEqual({ ttc: 120, ht: 100, byRate: [{ rate: 20, vat: 20 }], mixed: false, hideVat: false, lineRates: false });
  });

  it("ne montre la TVA que des lignes à TVA normale sur un bon mixte", () => {
    const lines = [line(300, { vatScheme: "marge" }), line(110, { vatScheme: "normale", vatRate: 10 })];
    const totals = receiptTotals({ vatMarginScheme: true }, lines, { ht: 10, vat: 2, ttc: 12, rate: 20 });
    expect(totals).toEqual({
      ttc: 422,
      ht: null,
      byRate: [
        { rate: 20, vat: 2 },
        { rate: 10, vat: 10 },
      ],
      mixed: true,
      hideVat: false,
      lineRates: true,
    });
    const notes = receiptNotes({ vatMarginScheme: true }, lines);
    expect(notes.notes).toContain(MARGIN_SCHEME_MENTION);
    expect(notes.hideVat).toBe(false);
  });

  it("n'ajoute pas la mention de franchise pour une seule ligne à 0 %", () => {
    const lines = [line(100, { vatScheme: "normale", vatRate: 0 }), line(120)];
    expect(receiptNotes(undefined, lines).notes).not.toContain(VAT_EXEMPT_MENTION);
  });

  it("masque toute TVA en franchise", () => {
    const lines = [line(110, { vatScheme: "normale", vatRate: 10 })];
    expect(receiptTotals({ vatExempt: true }, lines, noDelivery).hideVat).toBe(true);
    expect(receiptNotes({ vatExempt: true }, lines).notes).toContain(VAT_EXEMPT_MENTION);
  });

  it("ne déduit pas la franchise d'un article à 0 % dans une boutique assujettie", () => {
    const lines = [line(100, { vatScheme: "normale", vatRate: 0 })];
    expect(receiptNotes({ vatRate: 20 }, lines).notes).not.toContain(VAT_EXEMPT_MENTION);
    // A shop at 0 % without the franchise setting keeps the old reading.
    expect(receiptNotes({ vatRate: 0 }, lines).notes).toContain(VAT_EXEMPT_MENTION);
    expect(receiptNotes({ vatRate: 20 }, [line(100, { vatRate: 0 })]).notes).toContain(VAT_EXEMPT_MENTION);
  });

  it("indique le taux de chaque ligne dès qu'il y a plusieurs taux", () => {
    const twoRates = [line(110, { vatScheme: "normale", vatRate: 10 }), line(120, { vatScheme: "normale" })];
    expect(receiptTotals(undefined, twoRates, noDelivery).lineRates).toBe(true);
    expect(receiptTotals(undefined, [line(120, { vatScheme: "normale" })], noDelivery).lineRates).toBe(false);
    expect(
      receiptTotals(undefined, [line(110, { vatScheme: "normale", vatRate: 10 })], { ht: 50, vat: 10, ttc: 60, rate: 20 })
        .lineRates,
    ).toBe(true);
  });

  it("affiche la TVA normale sur la livraison même si tous les articles sont au régime de la marge", () => {
    const lines = [line(120, { vatScheme: "marge" })];
    const totals = receiptTotals({ vatMarginScheme: true }, lines, { ht: 50, vat: 10, ttc: 60, rate: 20 });
    expect(totals).toMatchObject({
      ttc: 180,
      ht: null,
      hideVat: false,
      mixed: true,
      byRate: [{ rate: 20, vat: 10 }],
    });
  });
});
