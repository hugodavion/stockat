// @vitest-environment node
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { writeRegisterArchive, writeReceiptsArchive } = require("./registerArchiveFiles.cjs") as {
  writeRegisterArchive: (root: string, csv: string, reason: string, now?: Date) => string[];
  writeReceiptsArchive: (root: string, bookCsv: string, closuresCsv: string, reason: string, now?: Date) => string[];
};

let root = "";
afterEach(() => {
  if (root) fs.rmSync(root, { recursive: true, force: true });
});

describe("fichiers d'archive du registre", () => {
  it("ecrit le registre courant et celui du mois, et fige les mois passes", () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stockat-registre-"));
    writeRegisterArchive(root, "novembre", "courant", new Date(2026, 10, 30, 18, 0));
    writeRegisterArchive(root, "decembre", "courant", new Date(2026, 11, 2, 9, 0));
    const dir = path.join(root, "registre");
    expect(fs.readdirSync(dir).sort()).toEqual(["registre-2026-11.csv", "registre-2026-12.csv", "registre-des-achats.csv"]);
    expect(fs.readFileSync(path.join(dir, "registre-2026-11.csv"), "utf8")).toBe("novembre");
    expect(fs.readFileSync(path.join(dir, "registre-des-achats.csv"), "utf8")).toBe("decembre");
  });

  it("garde une copie datee avant un effacement, sans toucher aux autres fichiers", () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stockat-registre-"));
    const dir = path.join(root, "registre");
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "notes.txt"), "a garder");
    writeRegisterArchive(root, "avant", "avant-effacement", new Date(2026, 11, 3, 14, 5, 9));
    expect(fs.readFileSync(path.join(dir, "registre-avant-effacement-2026-12-03-140509.csv"), "utf8")).toBe("avant");
    expect(fs.readFileSync(path.join(dir, "notes.txt"), "utf8")).toBe("a garder");
  });

  it("refuse un motif inconnu", () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stockat-registre-"));
    expect(() => writeRegisterArchive(root, "x", "../../ailleurs")).toThrow();
    expect(fs.existsSync(path.join(root, "registre"))).toBe(false);
  });
});

describe("fichiers d'archive du livre des recettes", () => {
  it("ecrit le livre courant, celui du mois et les clotures", () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stockat-recettes-"));
    writeReceiptsArchive(root, "livre", "clotures", "courant", new Date(2026, 11, 3, 9, 0));
    const dir = path.join(root, "recettes");
    expect(fs.readdirSync(dir).sort()).toEqual(["clotures.csv", "livre-des-recettes-2026-12.csv", "livre-des-recettes.csv"]);
    expect(fs.readFileSync(path.join(dir, "clotures.csv"), "utf8")).toBe("clotures");
    expect(fs.readFileSync(path.join(dir, "livre-des-recettes-2026-12.csv"), "utf8")).toBe("livre");
  });

  it("garde une copie datee du livre et des clotures avant une restauration", () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stockat-recettes-"));
    writeReceiptsArchive(root, "livre", "clotures", "avant-restauration", new Date(2026, 11, 3, 14, 5, 9));
    const files = fs.readdirSync(path.join(root, "recettes"));
    expect(files).toContain("livre-des-recettes-avant-restauration-2026-12-03-140509.csv");
    expect(files).toContain("clotures-avant-restauration-2026-12-03-140509.csv");
  });

  it("refuse un motif inconnu", () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stockat-recettes-"));
    expect(() => writeReceiptsArchive(root, "a", "b", "autre")).toThrow();
  });
});
