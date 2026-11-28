import { describe, expect, it } from "vitest";
import { detailsOf, dimensionsOf, expandLabels, LABEL_DEFAULTS, pageGeometry, paginateLabels, sanitizeLabelOptions, tagPrice } from "@/lib/labels";
import type { ProductRow } from "@/lib/types";

function row(id: string, available: number): ProductRow {
  return {
    id,
    reference: id,
    name: `Article ${id}`,
    description: "",
    category: "Autre",
    purchasePrice: 10,
    salePrice: 20,
    initialStock: available,
    alertThreshold: 0,
    photo: null,
    notes: "",
    status: "en_stock",
    archived: 0,
    createdAt: "",
    updatedAt: "",
    entries: 0,
    exits: 0,
    available,
    isAlert: false,
    isOut: available <= 0,
    inStockSince: null,
    stockValue: 0,
    saleValue: 0,
    potentialMargin: 0,
  };
}

describe("etiquettes", () => {
  it("imprime une seule etiquette pour un article en mode rouleau", () => {
    const options = { ...LABEL_DEFAULTS, mode: "rouleau" as const };
    const pages = paginateLabels(expandLabels([row("a", 1)], "une"), options);
    expect(pages).toHaveLength(1);
    expect(pages[0].slots).toHaveLength(1);
  });

  it("repete selon le stock, au moins une fois", () => {
    expect(expandLabels([row("a", 3), row("b", 0)], "stock").map((item) => item.id)).toEqual(["a", "a", "a", "b"]);
  });

  it("remplit une planche A4 et saute les etiquettes deja utilisees", () => {
    const options = { ...LABEL_DEFAULTS, preset: "a4-3x8" as const, skip: 22 };
    const pages = paginateLabels([row("a", 1), row("b", 1), row("c", 1)], options);
    expect(pages).toHaveLength(2);
    expect(pages[0].slots).toHaveLength(24);
    expect(pages[0].slots.slice(0, 22).every((slot) => slot === null)).toBe(true);
    expect(pages[0].slots[22]?.id).toBe("a");
    expect(pages[1].slots[0]?.id).toBe("c");
  });

  it("centre la grille sur la page A4", () => {
    const geometry = pageGeometry({ ...LABEL_DEFAULTS, preset: "a4-2x7" });
    expect(geometry.marginLeft).toBeCloseTo(5.9);
    expect(geometry.marginTop).toBeCloseTo(15.15);
  });

  it("borne les reglages invalides", () => {
    const options = sanitizeLabelOptions({ rollWidth: -5, skip: 999, mode: "x" as never, preset: "a4-3x8" });
    expect(options.mode).toBe("planche");
    expect(options.rollWidth).toBe(15);
    expect(options.skip).toBe(23);
    expect(options.showBarcode).toBe(false);
  });

  it("affiche un prix rond sans centimes", () => {
    expect(tagPrice(1250).replace(/\s/g, " ")).toBe("1 250 €");
    expect(tagPrice(89.9).replace(/\s/g, " ")).toBe("89,90 €");
  });

  it("decrit le meuble (caracteristiques et dimensions)", () => {
    expect(detailsOf({ material: "Chêne", era: "1950", style: "" })).toBe("Chêne · 1950");
    expect(dimensionsOf({ widthCm: 80, heightCm: 90, depthCm: null, lengthCm: null, diameterCm: 45 })).toBe(
      "L 80 cm · H 90 cm · Ø 45 cm",
    );
  });
});
