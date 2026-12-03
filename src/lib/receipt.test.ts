import { describe, expect, it } from "vitest";
import { DELIVERY_LABEL, paymentLabel, receiptNotes, VAT_EXEMPT_MENTION } from "@/lib/receipt";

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

  it("reprend le pied de page libre", () => {
    expect(receiptNotes({ receiptFooter: "  Garantie 3 mois.  " }, []).footer).toBe("Garantie 3 mois.");
  });

  it("affiche des libelles lisibles pour le paiement et la livraison", () => {
    expect(paymentLabel("especes")).toBe("Espèces");
    expect(paymentLabel("non_renseigne")).toBe("non renseigné");
    expect(DELIVERY_LABEL.a_planifier).toBe("à planifier");
  });
});
