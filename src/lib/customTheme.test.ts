import { describe, expect, it } from "vitest";
import { contrast, customThemeVars, readableWithWhite, validCustomColors } from "@/lib/customTheme";

describe("palette personnalisee", () => {
  it("accepte seulement trois couleurs valides", () => {
    expect(validCustomColors({ primary: "#AA0000", second: "#00aa00", paper: "#ffffff" })).toEqual({
      primary: "#aa0000",
      second: "#00aa00",
      paper: "#ffffff",
    });
    expect(validCustomColors({ primary: "red", second: "#00aa00", paper: "#ffffff" })).toBeNull();
    expect(validCustomColors({ primary: "#aa0000" })).toBeNull();
    expect(validCustomColors(null)).toBeNull();
  });

  it("fonce une couleur trop claire pour du texte blanc", () => {
    const yellow = readableWithWhite("#ffe066");
    expect(contrast(yellow, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    // A colour already dark enough is left as chosen.
    expect(readableWithWhite("#7b1e2b")).toBe("#7b1e2b");
  });

  it("garde un texte lisible sur fond clair comme sur fond sombre", () => {
    const light = customThemeVars({ primary: "#ffb3c1", second: "#bde0fe", paper: "#fdf6e3" });
    expect(contrast(light["--ink"], light["--surface"])).toBeGreaterThanOrEqual(7);
    expect(contrast(light["--terracotta"], "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrast(light["--forest"], "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(light["color-scheme"]).toBe("light");

    const dark = customThemeVars({ primary: "#c0392b", second: "#2e86c1", paper: "#14161a" });
    expect(dark["color-scheme"]).toBe("dark");
    expect(contrast(dark["--ink"], dark["--surface"])).toBeGreaterThanOrEqual(7);
  });

  it("definit toutes les variables d'un theme", () => {
    const vars = customThemeVars({ primary: "#7b1e2b", second: "#3d4b3f", paper: "#efe7dc" });
    for (const name of ["--paper", "--ink", "--terracotta", "--forest", "--wood", "--sidebar-text", "--pill-sold"]) {
      expect(vars[name]).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});
