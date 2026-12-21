import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const {
  createWebSyncController,
  safePathSegment,
  validateBaseUrl,
} = require("./webSync.cjs");

const tempDirs: string[] = [];

function makeTempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stockat-websync-"));
  tempDirs.push(dir);
  return path.join(dir, "web-sync.json");
}

function fakeEncryption(available = true) {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (text: string) => Buffer.from(`enc:${text}`, "utf8"),
    decryptString: (buf: Buffer) => buf.toString("utf8").replace(/^enc:/, ""),
  };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("validateBaseUrl", () => {
  it("accepte HTTPS sans slash final et refuse HTTP distant ou identifiants intégrés", () => {
    expect(validateBaseUrl("https://exemple.fr/api/stockat///", { isPackaged: true })).toBe(
      "https://exemple.fr/api/stockat",
    );
    expect(() => validateBaseUrl("http://exemple.fr/api/stockat", { isPackaged: true })).toThrow("HTTPS");
    expect(() => validateBaseUrl("https://user:pass@exemple.fr/api", { isPackaged: true })).toThrow();
    expect(validateBaseUrl("http://127.0.0.1:3000/api/stockat", { isPackaged: false })).toBe(
      "http://127.0.0.1:3000/api/stockat",
    );
    expect(() => validateBaseUrl("http://127.0.0.1:3000/api/stockat", { isPackaged: true })).toThrow("HTTPS");
  });
});

describe("safePathSegment", () => {
  it("refuse les traversées de chemin", () => {
    expect(safePathSegment("ph-123_ok", "Photo")).toBe("ph-123_ok");
    expect(() => safePathSegment("../secret", "Photo")).toThrow();
    expect(() => safePathSegment("a/b", "Photo")).toThrow();
  });
});

describe("createWebSyncController", () => {
  it("refuse d'enregistrer une clé en clair si safeStorage est indisponible", () => {
    const controller = createWebSyncController({
      storePath: makeTempStore(),
      encryption: fakeEncryption(false),
      isPackaged: true,
    });
    expect(() =>
      controller.saveConfig({
        enabled: true,
        baseUrl: "https://exemple.fr/api/stockat",
        apiKey: "secret-key",
      }),
    ).toThrow("chiffrement");
  });

  it("n'expose jamais la clé API via getConfig et envoie les bons en-têtes", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const controller = createWebSyncController({
      storePath: makeTempStore(),
      encryption: fakeEncryption(true),
      isPackaged: true,
      fetchImpl: async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ ok: true, protocolVersion: 1, siteName: "Démo" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });

    const saved = controller.saveConfig({
      enabled: true,
      baseUrl: "https://exemple.fr/api/stockat/",
      apiKey: "super-secret",
      autoSyncMinutes: 5,
    });
    expect(saved).toMatchObject({ enabled: true, hasApiKey: true, baseUrl: "https://exemple.fr/api/stockat" });
    expect("apiKey" in saved).toBe(false);
    expect("apiKeyEncrypted" in saved).toBe(false);

    const testRes = await controller.test();
    expect(testRes).toEqual({ ok: true, protocolVersion: 1, siteName: "Démo" });
    expect(calls[0]?.url).toBe("https://exemple.fr/api/stockat/status");
    const headers = calls[0]?.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer super-secret");
    expect(headers["X-Stockat-Protocol"]).toBe("1");
    expect(calls[0]?.init.redirect).toBe("error");
  });
});
