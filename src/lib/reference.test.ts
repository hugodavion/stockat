import { describe, expect, it } from "vitest";
import { normalizeReference, referencePrefix, suggestReference } from "@/lib/reference";

describe("reference proposee", () => {
  it("prend le numero suivant de la categorie", () => {
    expect(suggestReference("Buffet", ["BUF-001", "buf-003", "TBL-009"])).toBe("BUF-004");
    expect(suggestReference("Table", [])).toBe("TBL-001");
  });

  it("invente un prefixe pour une categorie creee par la boutique", () => {
    expect(referencePrefix("Vaisselier")).toBe("VAI");
    expect(referencePrefix("Éclairage")).toBe("ECL");
    expect(referencePrefix("?")).toBe("ART");
  });

  it("normalise une reference saisie", () => {
    expect(normalizeReference("  tbl-1   b ")).toBe("TBL-1 B");
  });

  it("ignore les references qui ne suivent pas le modele", () => {
    expect(suggestReference("Chaise", ["CHS-ABC", "CHS-12-B", "XCHS-005"])).toBe("CHS-001");
  });
});
