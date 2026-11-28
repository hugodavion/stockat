import { describe, expect, it } from "vitest";
import { CATEGORIES, categoryList, normalizeCategories } from "@/lib/categories";
import { withSettings } from "@/lib/settings";

describe("categories", () => {
  it("propose la liste par defaut sans reglage", () => {
    expect(categoryList(withSettings(), [])).toEqual([...CATEGORIES]);
  });

  it("garde la liste de l'utilisateur et les categories encore utilisees", () => {
    const settings = withSettings({ categories: ["Vaisselier", "Autre"] });
    expect(categoryList(settings, [{ category: "Table" }, { category: "vaisselier" }])).toEqual([
      "Vaisselier",
      "Autre",
      "Table",
    ]);
  });

  it("nettoie et dedoublonne", () => {
    expect(normalizeCategories(["  Jardin ", "jardin", "", 3, "Enfant"])).toEqual(["Jardin", "Enfant"]);
  });

  it("survit a une sauvegarde invalide", () => {
    expect(withSettings({}, { categories: "pas une liste" as never }).categories).toBeUndefined();
  });

});
