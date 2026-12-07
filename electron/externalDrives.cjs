// Guided copy of the data onto a USB key or an external disk (see external:* in main.cjs).
// The shop only plugs the drive in: Stockat finds it, writes the copy and says
// when it can be removed. Shops are often run by people who do not use the
// Windows file explorer, so nothing here asks them to pick a folder.
const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");

/** Folder written at the root of the external drive. */
const EXTERNAL_FOLDER = "Stockat-sauvegarde";
const LETTERS = "DEFGHIJKLMNOPQRSTUVWXYZ".split("");
// Win32_LogicalDisk.DriveType: 2 removable (USB key, SD card), 3 local disk
// (also external hard disks), 4 network, 5 CD/DVD.
const REMOVABLE = 2;
const LOCAL_DISK = 3;

/** Letter of the Windows drive ("C"), never offered as a target. */
function systemLetter() {
  return String(process.env.SystemDrive || "C:").charAt(0).toUpperCase();
}

/** Drive letters currently mounted, system drive excluded. Cheap: called every second or so. */
function presentLetters(exists = fs.existsSync, system = systemLetter()) {
  return LETTERS.filter((letter) => letter !== system && exists(`${letter}:\\`));
}

/**
 * Parses `Get-CimInstance Win32_LogicalDisk | ConvertTo-Json` (one object or a list).
 * Null when the text is not JSON: PowerShell failed, which is not "no drive".
 * @returns {{ letter: string, label: string, type: number, free: number }[] | null}
 */
function parseLogicalDisks(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const list = Array.isArray(data) ? data : data ? [data] : [];
  return list
    .map((disk) => ({
      letter: String(disk?.DeviceID ?? "").charAt(0).toUpperCase(),
      label: String(disk?.VolumeName ?? "").trim(),
      type: Number(disk?.DriveType),
      free: Number(disk?.FreeSpace) || 0,
    }))
    .filter((disk) => /^[A-Z]$/.test(disk.letter));
}

/**
 * Drives the copy may go to: USB keys and cards, plus a local disk that appeared
 * after the window opened (an external hard disk shows up as a local disk, so
 * "plugged in just now" is what tells it from the computer's own second disk).
 * `fresh` marks a drive plugged in after the window opened.
 */
function externalCandidates(disks, initialLetters, system = systemLetter()) {
  const before = new Set(initialLetters);
  return disks
    .filter((disk) => disk.letter !== system)
    .filter((disk) => disk.type === REMOVABLE || (disk.type === LOCAL_DISK && !before.has(disk.letter)))
    .map((disk) => ({ ...disk, fresh: !before.has(disk.letter) }))
    .sort((a, b) => a.letter.localeCompare(b.letter));
}

/**
 * Without PowerShell (blocked by a company policy, too slow): the letters that
 * appeared since the window opened, with no name nor free space.
 */
function fallbackCandidates(letters, initialLetters) {
  const before = new Set(initialLetters);
  return letters
    .filter((letter) => !before.has(letter))
    .map((letter) => ({ letter, label: "", type: 0, free: 0, fresh: true }));
}

/** Lists the logical disks through PowerShell (wmic is gone from recent Windows); null on failure. */
function queryDisks() {
  const command =
    "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Get-CimInstance Win32_LogicalDisk | Select-Object DeviceID,VolumeName,DriveType,FreeSpace | ConvertTo-Json -Compress";
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", command],
      { windowsHide: true, timeout: 15000 },
      (error, stdout) => resolve(error ? null : parseLogicalDisks(stdout)),
    );
  });
}

/** Files of a folder with their size (none if it does not exist); half-written ".tmp" files left out. */
async function filesOf(dir) {
  let entries = [];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return new Map();
  }
  const files = new Map();
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.endsWith(".tmp")) continue;
    try {
      files.set(entry.name, (await fs.promises.stat(path.join(dir, entry.name))).size);
    } catch {
      /* removed meanwhile */
    }
  }
  return files;
}

/** Photos to copy: missing on the drive, or of another size (cut short by an earlier copy). */
async function photosToCopy(sourceDir, targetDir) {
  const source = await filesOf(path.join(sourceDir, "photos"));
  const target = await filesOf(path.join(targetDir, "photos"));
  return [...source].filter(([name, size]) => target.get(name) !== size);
}

/** Bytes the copy will add: two copies of the data file, photos to copy, and legal archives. */
async function neededBytes(json, sourceDir, targetDir) {
  let bytes = Buffer.byteLength(json, "utf8") * 2;
  for (const [, size] of await photosToCopy(sourceDir, targetDir)) bytes += size;
  for (const folder of ["registre", "recettes"]) {
    for (const [, size] of await filesOf(path.join(sourceDir, folder))) bytes += size;
  }
  return bytes;
}

/**
 * Copies one file through a temporary name, flushed to the drive, then renamed:
 * a drive pulled out mid-copy never leaves a broken file under the real name.
 */
async function copyWhole(from, to) {
  const temp = `${to}.${process.pid}.tmp`;
  try {
    await fs.promises.copyFile(from, temp);
    const handle = await fs.promises.open(temp, "r+");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.promises.rename(temp, to);
  } catch (error) {
    await fs.promises.rm(temp, { force: true }).catch(() => {});
    throw error;
  }
}

/**
 * Writes the copy on the drive root: the data file (dated and "stockat-dernier.json",
 * read back and checked by `writeBackupFiles`), the photos, and the copies of the
 * purchase register and of the receipts book. Asynchronous file by file, so a
 * first copy of thousands of photos does not freeze the window.
 * @returns {Promise<string>} the folder written
 */
async function copyToExternal(root, json, sourceDir, writeBackupFiles) {
  const target = path.join(root, EXTERNAL_FOLDER);
  writeBackupFiles(target, json);
  const photos = await photosToCopy(sourceDir, target);
  if (photos.length) await fs.promises.mkdir(path.join(target, "photos"), { recursive: true });
  for (const [name] of photos) {
    await copyWhole(path.join(sourceDir, "photos", name), path.join(target, "photos", name));
  }
  for (const folder of ["registre", "recettes"]) {
    const files = await filesOf(path.join(sourceDir, folder));
    if (files.size) await fs.promises.mkdir(path.join(target, folder), { recursive: true });
    for (const name of files.keys()) await copyWhole(path.join(sourceDir, folder, name), path.join(target, folder, name));
  }
  return target;
}

/** A copy failure in plain French; the raw Node message ("EPERM: operation not permitted…") means nothing to a shop. */
function copyErrorMessage(error) {
  const code = error && typeof error === "object" ? error.code : undefined;
  if (code === "ENOSPC") return "La clé est pleine. Libérez de la place ou prenez une autre clé, puis réessayez.";
  if (code === "EROFS" || code === "EPERM" || code === "EACCES") {
    return "La clé est protégée contre l'écriture (petit bouton « Lock » sur certaines clés ou cartes). Déverrouillez-la ou prenez une autre clé.";
  }
  if (["ENOENT", "EIO", "ENODEV", "ENXIO", "EBUSY", "UNKNOWN"].includes(code)) {
    return "La clé a été retirée pendant la copie, ou ne répond plus. Rebranchez-la puis réessayez.";
  }
  return error instanceof Error ? error.message : "La copie n'a pas pu se faire.";
}

/** Photo folders of the copies on the drives plugged in, so a restore from a key finds its photos. */
function externalPhotoDirs(letters, exists = fs.existsSync) {
  return letters.map((letter) => `${letter}:\\${EXTERNAL_FOLDER}\\photos`).filter((dir) => exists(dir));
}

module.exports = {
  EXTERNAL_FOLDER,
  copyErrorMessage,
  copyToExternal,
  externalCandidates,
  externalPhotoDirs,
  fallbackCandidates,
  neededBytes,
  parseLogicalDisks,
  presentLetters,
  queryDisks,
  systemLetter,
};
