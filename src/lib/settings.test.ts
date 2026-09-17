import { describe, expect, it } from "vitest";
import { withSettings } from "@/lib/settings";

describe("thèmes", () => {
  it("conserve un thème accessible reconnu", () => {
    expect(withSettings({ theme: "ocean" }).theme).toBe("ocean");
    expect(withSettings({ theme: "nuit" }).theme).toBe("nuit");
  });

  it("revient au thème par défaut pour une ancienne sauvegarde", () => {
    expect(withSettings({}, { theme: undefined }).theme).toBe("terre");
  });

  it("conserve le nom de la boutique", () => {
    expect(withSettings({}, { businessName: "Atelier" }).businessName).toBe("Atelier");
  });
});
