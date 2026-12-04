import { describe, expect, it } from "vitest";
import { withSettings } from "@/lib/settings";

describe("thèmes", () => {
  it("conserve un thème accessible reconnu", () => {
    expect(withSettings({ theme: "ocean" }).theme).toBe("ocean");
    expect(withSettings({ theme: "nuit" }).theme).toBe("nuit");
    expect(withSettings({ theme: "noel" }).theme).toBe("noel");
  });

  it("revient au thème par défaut pour une ancienne sauvegarde", () => {
    expect(withSettings({}, { theme: undefined }).theme).toBe("terre");
  });

  it("remplace le theme Sauge et creme retire par le theme par defaut", () => {
    expect(withSettings({}, { theme: "foret" as never }).theme).toBe("terre");
  });

  it("garde la palette personnalisee et ignore une palette invalide", () => {
    const colors = { primary: "#123456", second: "#654321", paper: "#fafafa" };
    const saved = withSettings({ theme: "perso", customColors: colors });
    expect(saved.theme).toBe("perso");
    expect(saved.customColors).toEqual(colors);
    // Choosing another theme keeps the palette for later.
    expect(withSettings({ theme: "ocean" }, saved).customColors).toEqual(colors);
    expect(withSettings({ customColors: { primary: "rouge" } as never }).customColors).toBeUndefined();
  });

  it("conserve le nom de la boutique", () => {
    expect(withSettings({}, { businessName: "Atelier" }).businessName).toBe("Atelier");
  });

  it("lit encore le drapeau d'exemple d'une ancienne sauvegarde", () => {
    expect(withSettings({}, { exampleLoaded: 1 }).exampleLoaded).toBe(1);
    expect(withSettings({ exampleLoaded: 0 }, { exampleLoaded: 1 }).exampleLoaded).toBe(0);
  });
});

describe("rayons, vue et question TVA", () => {
  it("nettoie la liste des rayons", () => {
    expect(withSettings({ rayons: [" Meubles ", "meubles", "Vêtements"] }).rayons).toEqual(["Meubles", "Vêtements"]);
    expect(withSettings({ rayons: Array.from({ length: 11 }, (_, i) => `R${i}`) }).rayons).toHaveLength(10);
    // A single default rayon is the same as no setting: left out.
    expect(withSettings({ rayons: ["Meubles"] }).rayons).toBeUndefined();
  });

  it("ne garde que les catégories rangées dans un rayon connu", () => {
    const settings = withSettings({
      rayons: ["Meubles", "Vêtements"],
      categoryRayons: { Robe: "Vêtements", Table: "Inconnu" },
    });
    expect(settings.categoryRayons).toEqual({ Robe: "Vêtements" });
  });

  it("ne stocke que la vue tableau et la réponse à la question TVA", () => {
    expect(withSettings({ articlesView: "cartes" }).articlesView).toBeUndefined();
    expect(withSettings({ articlesView: "tableau" }).articlesView).toBe("tableau");
    expect(withSettings({ vatAsked: 1 }).vatAsked).toBe(1);
    expect("vatAsked" in withSettings({})).toBe(false);
  });
});
