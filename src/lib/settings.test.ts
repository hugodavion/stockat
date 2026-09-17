import { describe, expect, it } from "vitest";
import { withSettings } from "@/lib/settings";

describe("thèmes", () => {
  it("conserve un thème accessible reconnu", () => {
    expect(withSettings({ theme: "ocean" }).theme).toBe("ocean");
  });

  it("revient au thème par défaut pour une ancienne sauvegarde", () => {
    expect(withSettings({}, { theme: undefined }).theme).toBe("terre");
  });
});
