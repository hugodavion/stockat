// @vitest-environment node
import { describe, expect, it } from "vitest";
import { chainedCsv, checkChainedCsv, sha256Hex, sha256HexFallback } from "@/lib/chainedCsv";
import { newId } from "@/lib/format";

describe("CSV a empreintes chainees", () => {
  it("ajoute la colonne Empreinte et echappe les cellules", async () => {
    const csv = await chainedCsv(["A", "B"], [["1", "x;y"]], "TEST");
    const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe("A;B;Empreinte");
    expect(lines[1].startsWith('1;"x;y";')).toBe(true);
  });

  it("valide une archive intacte et repere une modification", async () => {
    const csv = await chainedCsv(["A", "B"], [["1", "x;y"]], "TEST");
    expect(await checkChainedCsv(csv, "TEST")).toBeNull();
    expect(await checkChainedCsv(csv.replace("x;y", "x;z"), "TEST")).toBe(1);
  });

  it("depend du point de depart de la chaine", async () => {
    const csv = await chainedCsv(["A", "B"], [["1", "x;y"]], "TEST");
    expect(await checkChainedCsv(csv, "AUTRE")).toBe(1);
  });

  it("fallback SHA-256 pur JS identique a WebCrypto sur plusieurs blocs et UTF-8", async () => {
    const samples = [
      "",
      "abc",
      "Été — 120,50 € · Stockat",
      "x".repeat(200),
      "chaîne multi-blocs ".repeat(20),
    ];
    for (const sample of samples) {
      expect(sha256HexFallback(sample)).toBe(await sha256Hex(sample));
    }
  });

  it("genere un UUID v4 valide meme sans crypto.randomUUID (HTTP LAN)", () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis.crypto, "randomUUID");
    Object.defineProperty(globalThis.crypto, "randomUUID", { value: undefined, configurable: true });
    try {
      const id = newId();
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    } finally {
      if (descriptor) Object.defineProperty(globalThis.crypto, "randomUUID", descriptor);
    }
  });
});
