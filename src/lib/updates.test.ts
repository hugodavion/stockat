import { describe, expect, it } from "vitest";
import { updateBanner, updateStatusText } from "@/lib/updates";

describe("bandeau de mise a jour", () => {
  it("affiche la progression pendant le telechargement", () => {
    const content = updateBanner({ status: "downloading", version: "1.2.2", error: null, progress: 42 });
    expect(content?.tone).toBe("progress");
    expect(content?.percent).toBe(42);
    expect(content?.title).toContain("1.2.2");
    expect(content?.title).toContain("42 %");
  });

  it("annonce une version prete avec la marche a suivre", () => {
    const content = updateBanner({ status: "ready", version: "1.2.2", error: null, progress: 100 });
    expect(content?.tone).toBe("ready");
    expect(content?.title).toBe("La nouvelle version de Stockat 1.2.2 est prête.");
    expect(content?.detail).toContain("quand vous fermerez Stockat");
  });

  it("reste silencieux quand il n'y a rien a signaler", () => {
    for (const status of ["idle", "checking", "up-to-date", "error", "unsupported"] as const) {
      expect(updateBanner({ status, version: "1.2.1", error: null, progress: null })).toBeNull();
    }
    expect(updateBanner(null)).toBeNull();
  });

  it("borne un pourcentage incoherent", () => {
    expect(updateBanner({ status: "downloading", version: null, error: null, progress: 250 })?.percent).toBe(100);
    expect(updateBanner({ status: "downloading", version: null, error: null, progress: null })?.percent).toBe(0);
  });

  it("donne le pourcentage dans les reglages", () => {
    expect(updateStatusText({ status: "downloading", version: "1.2.2", error: null, progress: 7 })).toContain("7 %");
    expect(updateStatusText({ status: "up-to-date", version: "1.2.1", error: null, progress: null })).toBe("Stockat est à jour.");
  });

  it("donne la vraie cause d'une mise à jour qui n'aboutit pas", () => {
    const text = updateStatusText({ status: "error", version: "1.5.2", error: "Telechargement impossible (404).", progress: null });
    expect(text).toContain("(Telechargement impossible (404).)");
  });
});
