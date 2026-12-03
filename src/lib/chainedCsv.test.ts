// @vitest-environment node
import { describe, expect, it } from "vitest";
import { chainedCsv, checkChainedCsv } from "@/lib/chainedCsv";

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
});
