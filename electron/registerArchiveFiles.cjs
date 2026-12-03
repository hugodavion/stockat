// Archive files of the purchase register and the receipts book (see register:archive
// and receipts:archive in main.cjs).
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

/** AAAA-MM and AAAA-MM-JJ-HHMMSS stamps (local time) used in the file names. */
function stamps(now) {
  const month = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  const moment = `${month}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return { month, moment };
}

/**
 * Writes one archive in <root>/<folder>. For each { name, prefix, csv, monthly }:
 * - <name>.csv: always the current content (overwritten);
 * - <prefix>-AAAA-MM.csv when `monthly`: the content as of the end of that month
 *   (only the current month's file is rewritten, older months stay as they were);
 * - <prefix>-<reason>-AAAA-MM-JJ-HHMMSS.csv: copy taken before an erase or a restore.
 * Returns the files written.
 */
function writeArchiveFiles(root, folder, files, reason, now = new Date()) {
  if (!REGISTER_REASONS.has(reason)) throw new TypeError("Motif d'archivage invalide.");
  const dir = path.join(root, folder);
  fs.mkdirSync(dir, { recursive: true });
  const { month, moment } = stamps(now);
  const written = [];
  for (const { name, prefix, csv, monthly } of files) {
    const targets = [path.join(dir, `${name}.csv`)];
    if (monthly) targets.push(path.join(dir, `${prefix}-${month}.csv`));
    if (reason !== "courant") targets.push(path.join(dir, `${prefix}-${reason}-${moment}.csv`));
    for (const file of targets) writeWhole(file, csv);
    written.push(...targets);
  }
  return written;
}

/** Purchase register in <root>/registre: registre-des-achats.csv, registre-AAAA-MM.csv, dated copies. */
function writeRegisterArchive(root, csv, reason, now = new Date()) {
  return writeArchiveFiles(
    root,
    "registre",
    [{ name: "registre-des-achats", prefix: "registre", csv, monthly: true }],
    reason,
    now,
  );
}

/**
 * Receipts book in <root>/recettes: livre-des-recettes.csv, livre-des-recettes-AAAA-MM.csv,
 * clotures.csv, and dated copies of both before an erase or a restore.
 */
function writeReceiptsArchive(root, bookCsv, closuresCsv, reason, now = new Date()) {
  return writeArchiveFiles(
    root,
    "recettes",
    [
      { name: "livre-des-recettes", prefix: "livre-des-recettes", csv: bookCsv, monthly: true },
      { name: "clotures", prefix: "clotures", csv: closuresCsv, monthly: false },
    ],
    reason,
    now,
  );
}

module.exports = { writeRegisterArchive, writeReceiptsArchive, REGISTER_REASONS };
