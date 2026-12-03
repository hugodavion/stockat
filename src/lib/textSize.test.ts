import { describe, expect, it } from "vitest";
import { zoomFactor } from "@/lib/textSize";

describe("taille du texte", () => {
  it("agrandit l'interface selon le choix, normal par defaut", () => {
    expect(zoomFactor(undefined)).toBe(1);
    expect(zoomFactor("grand")).toBe(1.15);
    expect(zoomFactor("tres-grand")).toBe(1.3);
  });
});
