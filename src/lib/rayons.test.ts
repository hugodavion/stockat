import { describe, expect, it } from "vitest";
import {
  CLOTHING_CATEGORIES,
  categoriesOf,
  filterByRayon,
  moveCategory,
  rayonList,
  rayonOf,
  removeRayon,
  renameCategoryRayon,
  renameRayon,
  withClothingRayon,
  hasClothingRayon,
  shownRayon,
} from "@/lib/rayons";
import { withSettings } from "@/lib/settings";

describe("rayons", () => {
  it("met tout dans Meubles sans réglage", () => {
    expect(rayonList({})).toEqual(["Meubles"]);
    expect(rayonOf("Table", {})).toBe("Meubles");
    expect(rayonOf("Inconnue", null)).toBe("Meubles");
  });

  it("ajoute le rayon Vêtements avec ses catégories, une seule fois", () => {
    const once = withSettings(withClothingRayon({}));
    expect(once.rayons).toEqual(["Meubles", "Vêtements"]);
    expect(rayonOf("Robe", once)).toBe("Vêtements");
    expect(rayonOf("robe", once)).toBe("Vêtements");
    expect(rayonOf("Table", once)).toBe("Meubles");
    expect(categoriesOf("Vêtements", once, [])).toEqual(CLOTHING_CATEGORIES);
    expect(categoriesOf("Meubles", once, [])).toContain("Table");
    expect(withSettings(withClothingRayon(once))).toEqual(once);
  });

  it("range dans le premier rayon une catégorie absente des réglages", () => {
    const settings = withSettings(withClothingRayon({}));
    expect(rayonOf("Pull", settings)).toBe("Meubles");
    expect(categoriesOf("Meubles", settings, [{ category: "Pull" }])).toContain("Pull");
  });

  it("déplace, renomme et retire", () => {
    let settings = withSettings(withClothingRayon({}));
    settings = withSettings(moveCategory(settings, "Sac", "Meubles"), settings);
    expect(rayonOf("Sac", settings)).toBe("Meubles");
    settings = withSettings(renameCategoryRayon(settings, "Robe", "Robe longue"), settings);
    expect(rayonOf("Robe longue", settings)).toBe("Vêtements");
    settings = withSettings(renameRayon(settings, "Vêtements", "Dressing"), settings);
    expect(rayonOf("Robe longue", settings)).toBe("Dressing");
    expect(() => removeRayon(settings, "Dressing")).toThrow("Ce rayon contient encore des catégories.");
    settings = withSettings({ rayons: ["Meubles", "Dressing", "Vide"] }, settings);
    expect(withSettings(removeRayon(settings, "Vide"), settings).rayons).toEqual(["Meubles", "Dressing"]);
  });
});

describe("filtre par rayon", () => {
  it("ne garde que les articles du rayon choisi", () => {
    const settings = withSettings(withClothingRayon({}));
    const items = [{ category: "Robe" }, { category: "Table" }, { category: "Pull" }];
    expect(filterByRayon(items, "Vêtements", settings)).toEqual([{ category: "Robe" }]);
    expect(filterByRayon(items, "Meubles", settings)).toEqual([{ category: "Table" }, { category: "Pull" }]);
    expect(filterByRayon(items, "tous", settings)).toHaveLength(3);
  });
});

describe("rayon déjà créé à la main ou renommé", () => {
  it("réutilise un rayon « vêtements » écrit autrement au lieu d'en créer un second", () => {
    const settings = withSettings(withClothingRayon({ rayons: ["Meubles", "vêtements"] }));
    expect(settings.rayons).toEqual(["Meubles", "vêtements"]);
    expect(rayonOf("Robe", settings)).toBe("vêtements");
    expect(hasClothingRayon({ rayons: ["Meubles", "VÊTEMENTS"] })).toBe(true);
    expect(hasClothingRayon({})).toBe(false);
  });

  it("revient à « tous » quand l'onglet choisi n'existe plus", () => {
    const settings = { rayons: ["Meubles", "Mode"] };
    expect(shownRayon("Vêtements", settings)).toBe("tous");
    expect(shownRayon("Mode", settings)).toBe("Mode");
    expect(shownRayon("tous", settings)).toBe("tous");
    expect(shownRayon("Mode", {})).toBe("tous");
  });
});
