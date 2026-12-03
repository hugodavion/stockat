// Fichiers d'archive du registre des achats (voir register:archive dans main.cjs).
// Stockat ecrit ces fichiers mais ne les supprime jamais.
const fs = require("fs");
const path = require("path");

const REGISTER_REASONS = new Set(["courant", "avant-effacement", "avant-restauration"]);

/** Write through a temporary file then rename, so a crash never leaves half a file. */
function writeWhole(file, content) {
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temp, content, "utf8");
  fs.renameSync(temp, file);
}

function pad(n) {
  return String(n).padStart(2, "0");
}

/**
 * Writes the archive in <root>/registre:
 * - registre-des-achats.csv: always the current register (overwritten);
 * - registre-AAAA-MM.csv: the register as of the end of that month (only the
 *   current month's file is rewritten, older months stay as they were);
 * - registre-<reason>-AAAA-MM-JJ-HHMMSS.csv: copy taken before an erase or a restore.
 * Returns the files written.
 */
function writeRegisterArchive(root, csv, reason, now = new Date()) {
  if (!REGISTER_REASONS.has(reason)) throw new TypeError("Motif d'archivage invalide.");
  const dir = path.join(root, "registre");
  fs.mkdirSync(dir, { recursive: true });
  const month = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  const files = [path.join(dir, "registre-des-achats.csv"), path.join(dir, `registre-${month}.csv`)];
  if (reason !== "courant") {
    const stamp = `${month}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    files.push(path.join(dir, `registre-${reason}-${stamp}.csv`));
  }
  for (const file of files) writeWhole(file, csv);
  return files;
}

module.exports = { writeRegisterArchive, REGISTER_REASONS };
