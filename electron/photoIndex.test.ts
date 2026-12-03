// @vitest-environment node
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { commonPhotoIds } = require("./photoIndex.cjs") as { commonPhotoIds: (dirs: string[]) => string[] };

let root = "";

/** Photo folder "<name>/photos" holding the given ids. */
function folder(name: string, ids: string[]): string {
  const dir = path.join(root, name, "photos");
  fs.mkdirSync(dir, { recursive: true });
  for (const id of ids) fs.writeFileSync(path.join(dir, `${id}.jpg`), "x");
  return dir;
}

afterEach(() => {
  if (root) fs.rmSync(root, { recursive: true, force: true });
});

describe("index des photos sauvegardees", () => {
  it("ne compte que les photos presentes dans tous les dossiers", () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stockat-photos-"));
    const main = folder("main", ["a", "b", "c"]);
    const usb = folder("usb", ["a"]);
    expect(commonPhotoIds([main, usb])).toEqual(["a"]);
  });

  it("renvoie toutes les photos vers une cle choisie apres coup", () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stockat-photos-"));
    const main = folder("main", ["a", "b"]);
    fs.mkdirSync(path.join(root, "usb"));
    expect(commonPhotoIds([main, path.join(root, "usb", "photos")])).toEqual([]);
  });

  it("ignore une cle debranchee", () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stockat-photos-"));
    const main = folder("main", ["a", "b"]);
    expect(commonPhotoIds([main, path.join(root, "absente", "photos")]).sort()).toEqual(["a", "b"]);
  });
});
