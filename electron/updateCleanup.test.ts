// @vitest-environment node
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { cleanOldInstallers } = require("./updateCleanup.cjs") as {
  cleanOldInstallers: (folder: string, keep?: string | null) => string[];
};

let root = "";

/** Fresh temp tree with a "Stockat-maj" folder holding the given files. */
function setup(files: string[]): string {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "stockat-clean-"));
  const folder = path.join(root, "Stockat-maj");
  fs.mkdirSync(folder);
  for (const name of files) fs.writeFileSync(path.join(folder, name), "x");
  return folder;
}

afterEach(() => {
  if (root) fs.rmSync(root, { recursive: true, force: true });
  root = "";
});

describe("menage des anciens installateurs", () => {
  it("supprime les installateurs deja appliques", () => {
    const folder = setup(["Stockat-1.3.0-Setup-x64.exe", "Stockat-1.3.1-Setup-x64.exe.part"]);
    expect(cleanOldInstallers(folder).sort()).toEqual(["Stockat-1.3.0-Setup-x64.exe", "Stockat-1.3.1-Setup-x64.exe.part"]);
    expect(fs.readdirSync(folder)).toEqual([]);
  });

  it("garde l'installateur qui attend d'etre lance", () => {
    const folder = setup(["Stockat-1.3.0-Setup-x64.exe", "Stockat-1.3.1-Setup-x64.exe"]);
    cleanOldInstallers(folder, path.join(folder, "Stockat-1.3.1-Setup-x64.exe"));
    expect(fs.readdirSync(folder)).toEqual(["Stockat-1.3.1-Setup-x64.exe"]);
  });

  it("ne touche a rien d'autre que les installateurs", () => {
    const folder = setup(["stockat-sauvegarde.json", "notes.txt", "Autre-1.0.exe"]);
    fs.mkdirSync(path.join(folder, "Stockat-dossier.exe"));
    expect(cleanOldInstallers(folder)).toEqual([]);
    expect(fs.readdirSync(folder).sort()).toEqual(["Autre-1.0.exe", "Stockat-dossier.exe", "notes.txt", "stockat-sauvegarde.json"]);
  });

  it("refuse tout dossier qui n'est pas celui des mises a jour", () => {
    setup([]);
    const other = path.join(root, "Le Comptoir");
    fs.mkdirSync(other);
    fs.writeFileSync(path.join(other, "Stockat-1.3.0-Setup-x64.exe"), "x");
    expect(cleanOldInstallers(other)).toEqual([]);
    expect(fs.existsSync(path.join(other, "Stockat-1.3.0-Setup-x64.exe"))).toBe(true);
  });

  it("ne plante pas si le dossier n'existe pas", () => {
    expect(cleanOldInstallers(path.join(os.tmpdir(), "absent-xyz", "Stockat-maj"))).toEqual([]);
  });
});
