const { app } = require("electron");
const fs = require("fs");
const path = require("path");
const { backupsToDelete } = require("./backupRetention.cjs");
const external = require("./externalDrives.cjs");

const MAX_BACKUP_BYTES = 100 * 1024 * 1024;
const MAX_EXPORT_BYTES = 100 * 1024 * 1024;
const MAX_REGISTER_BYTES = 20 * 1024 * 1024;
const MAX_FILENAME_LENGTH = 128;
const PHOTO_ID = /^[A-Za-z0-9-]{8,80}$/;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

/** Extracts a plain message string from an unknown thrown value. */
function asErrorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

/** Writes a file atomically via a temporary sibling file and fsync before rename. */
function atomicWrite(file, content) {
  const temp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
  let descriptor;
  try {
    descriptor = fs.openSync(temp, "wx", 0o600);
    fs.writeFileSync(descriptor, content, "utf8");
    fs.fsyncSync(descriptor);
    fs.closeSync(descriptor);
    descriptor = undefined;
    fs.renameSync(temp, file);
  } catch (error) {
    if (descriptor !== undefined) fs.closeSync(descriptor);
    try {
      fs.unlinkSync(temp);
    } catch {
      // Temporary file may not have been created yet.
    }
    throw error;
  }
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function storePath() {
  return path.join(app.getPath("userData"), "desktop.json");
}

function readStore() {
  try {
    return JSON.parse(fs.readFileSync(storePath(), "utf8"));
  } catch {
    return {};
  }
}

function writeStore(data) {
  fs.mkdirSync(path.dirname(storePath()), { recursive: true });
  atomicWrite(storePath(), JSON.stringify(data, null, 2));
}

function defaultBackupDir() {
  return path.join(app.getPath("documents"), "Stockat", "sauvegardes");
}

function backupDirFrom(store) {
  const previousDefaults = ["Comptoir", "Inventaire"].map((name) =>
    path.resolve(app.getPath("documents"), name, "sauvegardes"),
  );
  if (!store.backupDir || previousDefaults.includes(path.resolve(store.backupDir))) {
    return defaultBackupDir();
  }
  return store.backupDir;
}

function stampName() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const millis = String(d.getMilliseconds()).padStart(3, "0");
  return `stockat-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${millis}`;
}

function uniqueBackupPath(dir) {
  const base = stampName();
  for (let suffix = 0; suffix < 1_000; suffix += 1) {
    const candidate = path.join(dir, `${base}${suffix ? `-${String(suffix).padStart(3, "0")}` : ""}.json`);
    if (!fs.existsSync(candidate)) return candidate;
  }
  throw new Error("Impossible de creer un nom de sauvegarde unique.");
}

/** Validates JSON backup text size and top-level schema before writing or returning it. */
function validateBackupJson(json) {
  if (typeof json !== "string") throw new TypeError("La sauvegarde doit etre du texte JSON.");
  if (Buffer.byteLength(json, "utf8") > MAX_BACKUP_BYTES) {
    throw new RangeError("La sauvegarde depasse la taille maximale autorisee (100 Mo).");
  }
  let data;
  try {
    data = JSON.parse(json);
  } catch {
    throw new TypeError("La sauvegarde contient un JSON invalide.");
  }
  if (
    !data ||
    (data.version !== 1 && data.version !== 2 && data.version !== 3 && data.version !== 4 && data.version !== 5 && data.version !== 6) ||
    !Array.isArray(data.products) ||
    !Array.isArray(data.movements)
  ) {
    throw new TypeError("Le contenu de la sauvegarde est invalide.");
  }
  return json;
}

function verifyWrittenBackup(file, expected) {
  const written = fs.readFileSync(file, "utf8");
  validateBackupJson(written);
  if (written !== expected) throw new Error(`La verification de ${path.basename(file)} a echoue.`);
}

function prune(dir) {
  let files = [];
  try {
    files = fs
      .readdirSync(dir)
      .filter((name) => name.startsWith("stockat-") && name.endsWith(".json") && name !== "stockat-dernier.json")
      .map((name) => ({ name, time: fs.statSync(path.join(dir, name)).mtimeMs }));
  } catch {
    return;
  }
  // Recent copies plus the last copy of each of the last 14 working days (see backupRetention.cjs).
  for (const name of backupsToDelete(files)) {
    try {
      fs.unlinkSync(path.join(dir, name));
    } catch {
      /* ignore */
    }
  }
}

/** Writes a timestamped backup and updates stockat-dernier.json, verifying both on disk. */
function writeBackupFiles(dir, json) {
  ensureDir(dir);
  const dated = uniqueBackupPath(dir);
  const latest = path.join(dir, "stockat-dernier.json");
  atomicWrite(dated, json);
  verifyWrittenBackup(dated, json);
  atomicWrite(latest, json);
  verifyWrittenBackup(latest, json);
  prune(dir);
  return dated;
}

function photoDirs() {
  const store = readStore();
  const dirs = [path.join(backupDirFrom(store), "photos")];
  if (store.extraDir) dirs.push(path.join(store.extraDir, "photos"));
  return dirs;
}

function photoFile(dir, id) {
  if (typeof id !== "string" || !PHOTO_ID.test(id)) throw new TypeError("Identifiant de photo invalide.");
  return path.join(dir, `${id}.jpg`);
}

// Photo folders of the copies on plugged-in drives, cached up to 60 s (2 s when none found yet).
let externalPhotoCache = { at: 0, dirs: [] };
function externalPhotoDirsCached() {
  const ttl = externalPhotoCache.dirs.length ? 60_000 : 2_000;
  if (Date.now() - externalPhotoCache.at > ttl) {
    externalPhotoCache = { at: Date.now(), dirs: external.externalPhotoDirs(external.presentLetters()) };
  }
  return externalPhotoCache.dirs;
}

/** Reads a photo from the first folder holding it, or returns null. */
function readPhotoFrom(dirs, id) {
  for (const dir of dirs) {
    try {
      const bytes = fs.readFileSync(photoFile(dir, id));
      if (bytes.length > MAX_PHOTO_BYTES) continue;
      return `data:image/jpeg;base64,${bytes.toString("base64")}`;
    } catch {
      /* photo absent from this folder */
    }
  }
  return null;
}

module.exports = {
  MAX_EXPORT_BYTES,
  MAX_FILENAME_LENGTH,
  MAX_PHOTO_BYTES,
  MAX_REGISTER_BYTES,
  asErrorMessage,
  atomicWrite,
  backupDirFrom,
  ensureDir,
  externalPhotoDirsCached,
  photoDirs,
  photoFile,
  readPhotoFrom,
  readStore,
  stampName,
  validateBackupJson,
  writeBackupFiles,
  writeStore,
};
