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
 * @returns {{ letter: string, label: string, type: number, free: number }[]}
 */
function parseLogicalDisks(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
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
 * `fresh` marks a drive plugged in after the window opened: that one is copied
 * to without asking, since the person just plugged it in for this.
 */
function externalCandidates(disks, initialLetters, system = systemLetter()) {
  const before = new Set(initialLetters);
  return disks
    .filter((disk) => disk.letter !== system)
    .filter((disk) => disk.type === REMOVABLE || (disk.type === LOCAL_DISK && !before.has(disk.letter)))
    .map((disk) => ({ ...disk, fresh: !before.has(disk.letter) }))
    .sort((a, b) => a.letter.localeCompare(b.letter));
}

/** Lists the logical disks through PowerShell (wmic is gone from recent Windows). */
function queryDisks() {
  const command =
    "Get-CimInstance Win32_LogicalDisk | Select-Object DeviceID,VolumeName,DriveType,FreeSpace | ConvertTo-Json -Compress";
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", command],
      { windowsHide: true, timeout: 15000 },
      (error, stdout) => resolve(error ? [] : parseLogicalDisks(stdout)),
    );
  });
}

/** Files of a folder (none if it does not exist). */
function filesOf(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name);
  } catch {
    return [];
  }
}

/** Bytes the copy will add: two copies of the data file plus the photos not there yet. */
function neededBytes(json, sourceDir, targetDir) {
  let bytes = Buffer.byteLength(json, "utf8") * 2;
  const already = new Set(filesOf(path.join(targetDir, "photos")));
  for (const name of filesOf(path.join(sourceDir, "photos"))) {
    if (already.has(name) || name.endsWith(".tmp")) continue;
    try {
      bytes += fs.statSync(path.join(sourceDir, "photos", name)).size;
    } catch {
      /* photo removed meanwhile */
    }
  }
  return bytes;
}

/** Copies a folder's files; `onlyMissing` skips files already there (photos never change). */
function copyFolder(from, to, onlyMissing) {
  const names = filesOf(from);
  if (!names.length) return;
  fs.mkdirSync(to, { recursive: true });
  const already = onlyMissing ? new Set(filesOf(to)) : new Set();
  for (const name of names) {
    if (already.has(name) || name.endsWith(".tmp")) continue;
    fs.copyFileSync(path.join(from, name), path.join(to, name));
  }
}

/**
 * Writes the copy on the drive root: the data file (dated and "stockat-dernier.json",
 * read back and checked by `writeBackupFiles`), the photos, and the copies of the
 * purchase register and of the receipts book.
 * @returns {string} the folder written
 */
function copyToExternal(root, json, sourceDir, writeBackupFiles) {
  const target = path.join(root, EXTERNAL_FOLDER);
  writeBackupFiles(target, json);
  copyFolder(path.join(sourceDir, "photos"), path.join(target, "photos"), true);
  for (const folder of ["registre", "recettes"]) {
    copyFolder(path.join(sourceDir, folder), path.join(target, folder), false);
  }
  return target;
}

/** Photo folders of the copies on the drives plugged in, so a restore from a key finds its photos. */
function externalPhotoDirs(letters, exists = fs.existsSync) {
  return letters.map((letter) => `${letter}:\\${EXTERNAL_FOLDER}\\photos`).filter((dir) => exists(dir));
}

module.exports = {
  EXTERNAL_FOLDER,
  copyToExternal,
  externalCandidates,
  externalPhotoDirs,
  neededBytes,
  parseLogicalDisks,
  presentLetters,
  queryDisks,
  systemLetter,
};
