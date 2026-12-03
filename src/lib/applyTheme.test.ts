import { afterEach, describe, expect, it, vi } from "vitest";
import { applySavedTheme, applyTheme, beginLocalThemeChoice, endLocalThemeChoice } from "@/lib/applyTheme";

afterEach(() => {
  vi.useRealTimers();
});

describe("application du theme", () => {
  it("coupe les transitions le temps du changement", () => {
    vi.useFakeTimers();
    const root = document.createElement("div");
    applyTheme("ocean", null, root);
    expect(root.dataset.theme).toBe("ocean");
    expect(root.classList.contains("theme-switching")).toBe(true);
    vi.advanceTimersByTime(200);
    expect(root.classList.contains("theme-switching")).toBe(false);
  });

  it("pose puis retire les couleurs de la palette personnalisee", () => {
    const root = document.createElement("div");
    applyTheme("perso", { primary: "#123456", second: "#2e7d32", paper: "#fafafa" }, root);
    expect(root.style.getPropertyValue("--terracotta")).toBe("#123456");
    expect(root.style.getPropertyValue("--paper")).toBe("#fafafa");
    applyTheme("terre", null, root);
    expect(root.style.getPropertyValue("--terracotta")).toBe("");
    expect(root.dataset.theme).toBe("terre");
  });

  it("ignore un ancien choix enregistre pendant qu'un nouveau s'enregistre", () => {
    beginLocalThemeChoice();
    applyTheme("noel");
    applySavedTheme("ocean");
    expect(document.documentElement.dataset.theme).toBe("noel");
    endLocalThemeChoice();
    applySavedTheme("noel");
    expect(document.documentElement.dataset.theme).toBe("noel");
  });
});
