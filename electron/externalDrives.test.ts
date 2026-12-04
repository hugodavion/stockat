// @vitest-environment node
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

type Disk = { letter: string; label: string; type: number; free: number };
const require = createRequire(import.meta.url);
const drives = require("./externalDrives.cjs") as {
  EXTERNAL_FOLDER: string;
  copyToExternal: (root: string, json: string, sourceDir: string, write: (dir: string, json: string) => void) => string;
  externalCandidates: (disks: Disk[], initial: string[], system?: string) => (Disk & { fresh: boolean })[];
  externalPhotoDirs: (letters: string[], exists: (dir: string) => boolean) => string[];
  neededBytes: (json: string, sourceDir: string, targetDir: string) => number;
  parseLogicalDisks: (text: string) => Disk[];
  presentLetters: (exists: (dir: string) => boolean, system: string) => string[];
};

let root = "";
afterEach(() => {
  if (root) fs.rmSync(root, { recursive: true, force: true });
  root = "";
});

/** Writes a file, creating its folder. */
function put(file: string, content = "x") {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

describe("lecteurs externes", () => {
  it("lit la liste des disques de PowerShell, un seul objet ou une liste", () => {
    expect(drives.parseLogicalDisks('{"DeviceID":"E:","VolumeName":"KINGSTON","DriveType":2,"FreeSpace":1000}')).toEqual([
      { letter: "E", label: "KINGSTON", type: 2, free: 1000 },
    ]);
    expect(drives.parseLogicalDisks('[{"DeviceID":"C:","DriveType":3},{"DeviceID":"F:","VolumeName":null,"DriveType":3}]')).toEqual([
      { letter: "C", label: "", type: 3, free: 0 },
      { letter: "F", label: "", type: 3, free: 0 },
    ]);
    expect(drives.parseLogicalDisks("")).toEqual([]);
    expect(drives.parseLogicalDisks("pas du json")).toEqual([]);
  });

  it("propose les clés USB et les disques branchés depuis l'ouverture, jamais le disque système", () => {
    const disks: Disk[] = [
      { letter: "C", label: "", type: 3, free: 0 },
      { letter: "D", label: "DATA", type: 3, free: 0 },
      { letter: "E", label: "KINGSTON", type: 2, free: 0 },
      { letter: "F", label: "SEAGATE", type: 3, free: 0 },
      { letter: "G", label: "", type: 5, free: 0 },
      { letter: "Z", label: "", type: 4, free: 0 },
    ];
    const found = drives.externalCandidates(disks, ["C", "D", "E", "G", "Z"], "C");
    expect(found.map((disk) => [disk.letter, disk.fresh])).toEqual([
      ["E", false],
      ["F", true],
    ]);
    // A USB key on the system letter is never offered.
    expect(drives.externalCandidates([{ letter: "C", label: "", type: 2, free: 0 }], [], "C")).toEqual([]);
  });

  it("liste les lettres montées sans le disque système", () => {
    const mounted = new Set(["C:\\", "E:\\", "F:\\"]);
    expect(drives.presentLetters((dir) => mounted.has(dir), "C")).toEqual(["E", "F"]);
  });

  it("retrouve les photos des copies sur les lecteurs branchés", () => {
    const exists = (dir: string) => dir === `E:\\${drives.EXTERNAL_FOLDER}\\photos`;
    expect(drives.externalPhotoDirs(["E", "F"], exists)).toEqual([`E:\\${drives.EXTERNAL_FOLDER}\\photos`]);
  });
});

describe("copie sur le lecteur externe", () => {
  it("écrit les données, ajoute les photos manquantes et recopie registre et recettes", () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stockat-ext-"));
    const source = path.join(root, "sauvegardes");
    const drive = path.join(root, "E");
    put(path.join(source, "photos", "a.jpg"), "photo-a");
    put(path.join(source, "photos", "b.jpg"), "photo-b");
    put(path.join(source, "photos", "c.jpg.1.tmp"), "half");
    put(path.join(source, "registre", "registre-des-achats.csv"), "nouveau");
    put(path.join(source, "recettes", "clotures.csv"), "clotures");
    put(path.join(drive, drives.EXTERNAL_FOLDER, "photos", "a.jpg"), "ancienne-a");
    put(path.join(drive, drives.EXTERNAL_FOLDER, "registre", "registre-des-achats.csv"), "ancien");

    const json = '{"version":6,"products":[],"movements":[]}';
    expect(drives.neededBytes(json, source, path.join(drive, drives.EXTERNAL_FOLDER))).toBe(json.length * 2 + "photo-b".length);

    const written: string[] = [];
    const target = drives.copyToExternal(drive, json, source, (dir, data) => {
      written.push(dir);
      put(path.join(dir, "stockat-dernier.json"), data);
    });

    expect(target).toBe(path.join(drive, drives.EXTERNAL_FOLDER));
    expect(written).toEqual([target]);
    const read = (...parts: string[]) => fs.readFileSync(path.join(target, ...parts), "utf8");
    expect(read("stockat-dernier.json")).toBe(json);
    // Photos never change: one already on the drive is not copied again.
    expect(read("photos", "a.jpg")).toBe("ancienne-a");
    expect(read("photos", "b.jpg")).toBe("photo-b");
    expect(fs.existsSync(path.join(target, "photos", "c.jpg.1.tmp"))).toBe(false);
    expect(read("registre", "registre-des-achats.csv")).toBe("nouveau");
    expect(read("recettes", "clotures.csv")).toBe("clotures");
  });

  it("marche sans photo ni registre", () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stockat-ext-"));
    const target = drives.copyToExternal(path.join(root, "E"), "{}", path.join(root, "vide"), (dir, data) =>
      put(path.join(dir, "stockat-dernier.json"), data),
    );
    expect(fs.readdirSync(target)).toEqual(["stockat-dernier.json"]);
  });
});
