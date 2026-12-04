import { describe, expect, it } from "vitest";
import { lastReference, nextReference, normalizeReference, referenceOwner, referencePrefix, suggestReference } from "@/lib/reference";
import { withClothingRayon } from "@/lib/rayons";
import { withSettings } from "@/lib/settings";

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

describe("référence suivante selon l'habitude de la boutique", () => {
  const clothes = withSettings(withClothingRayon({}));
  let day = 0;
  /** A product created one day after the previous one. */
  const item = (reference: string, category = "Buffet", extra: Record<string, unknown> = {}) => ({
    id: reference,
    reference,
    name: `Article ${reference}`,
    category,
    createdAt: new Date(Date.UTC(2026, 0, 1 + day++)).toISOString(),
    ...extra,
  });

  it("garde le schéma par catégorie quand la boutique l'utilise", () => {
    const products = [item("BUF-001"), item("TBL-004", "Table")];
    expect(nextReference(products, "Meubles", "Chaise", clothes)).toBe("CHS-001");
  });

  it("ne suit pas un code-barres : le nombre serait arrondi", () => {
    const products = [item("BUF-001"), item("3760123456789012")];
    expect(nextReference(products, "Meubles", "Buffet", clothes)).toBe("BUF-002");
  });

  it("suit la numérotation de la boutique", () => {
    const products = [item("TBL-001", "Table"), item("M244"), item("M245")];
    expect(nextReference(products, "Meubles", "Table", clothes)).toBe("M246");
    expect(nextReference(products, "Meubles", "Table", clothes, ["M246"])).toBe("M247");
  });

  it("ne propose jamais un numéro pris dans un autre rayon, archivé ou en dépôt", () => {
    const products = [item("M245"), item("M250", "Robe", { archived: 1, consignment: { partyId: "d" } })];
    expect(nextReference(products, "Meubles", "Buffet", clothes)).toBe("M251");
  });

  it("garde le nombre de chiffres et sépare les rayons", () => {
    const products = [item("M245"), item("V-009", "Robe")];
    expect(nextReference(products, "Vêtements", "Robe", clothes)).toBe("V-010");
    expect(nextReference(products, "Meubles", "Buffet", clothes)).toBe("M246");
  });

  it("propose le schéma par catégorie pour un rayon vide", () => {
    expect(nextReference([item("M245")], "Vêtements", "Robe", clothes)).toBe(suggestReference("Robe", ["M245"]));
  });

  it("retrouve le dernier article du rayon et le propriétaire d'une référence", () => {
    const products = [item("M245"), item("V-009", "Robe")];
    expect(lastReference(products, "Meubles", clothes)?.reference).toBe("M245");
    expect(referenceOwner(products, " m245 ")?.id).toBe("M245");
    expect(referenceOwner(products, "M245", "M245")).toBeUndefined();
  });
});
