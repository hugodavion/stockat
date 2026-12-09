const { app, dialog, ipcMain, shell } = require("electron");
const fs = require("fs");
const path = require("path");
const { assertTrustedIpc } = require("./appProtocol.cjs");
const {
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
} = require("./backupStorage.cjs");
const external = require("./externalDrives.cjs");
const { commonPhotoIds } = require("./photoIndex.cjs");
const { REGISTER_REASONS, writeReceiptsArchive, writeRegisterArchive } = require("./registerArchiveFiles.cjs");
const updater = require("./updater.cjs");

/** Registers backup, archive, and photo-backup IPC handlers. */
function registerBackupIpc({ getMainWindow, closeController }) {
  // Archive of the purchase register (CSV with chained fingerprints). Never deleted by Stockat.
  ipcMain.handle("register:archive", async (event, csv, reason) => {
    assertTrustedIpc(event);
    if (typeof csv !== "string" || Buffer.byteLength(csv, "utf8") > MAX_REGISTER_BYTES) {
      throw new TypeError("Registre invalide.");
    }
    if (!REGISTER_REASONS.has(reason)) throw new TypeError("Motif d'archivage invalide.");
    const store = readStore();
    writeRegisterArchive(backupDirFrom(store), csv, reason);
    if (store.extraDir) {
      try {
        writeRegisterArchive(store.extraDir, csv, reason);
      } catch {
        // External copy unavailable (USB key removed): the main archive is written.
      }
    }
    return true;
  });

  // Archive of the receipts book and its day closures, same rules as the register.
  ipcMain.handle("receipts:archive", async (event, bookCsv, closuresCsv, reason) => {
    assertTrustedIpc(event);
    for (const csv of [bookCsv, closuresCsv]) {
      if (typeof csv !== "string" || Buffer.byteLength(csv, "utf8") > MAX_REGISTER_BYTES) {
        throw new TypeError("Livre des recettes invalide.");
      }
    }
    if (!REGISTER_REASONS.has(reason)) throw new TypeError("Motif d'archivage invalide.");
    const store = readStore();
    writeReceiptsArchive(backupDirFrom(store), bookCsv, closuresCsv, reason);
    if (store.extraDir) {
      try {
        writeReceiptsArchive(store.extraDir, bookCsv, closuresCsv, reason);
      } catch {
        // External copy unavailable (USB key removed): the main archive is written.
      }
    }
    return true;
  });

  ipcMain.handle("backup:save", async (event, json, options) => {
    assertTrustedIpc(event);
    validateBackupJson(json);
    const closing = Boolean(options && typeof options === "object" && options.closing);
    const store = readStore();
    const dir = backupDirFrom(store);
    const dated = writeBackupFiles(dir, json);
    closeController.setLatestBackupJson(json);
    store.lastPath = dated;
    store.lastAt = new Date().toISOString();
    store.backupDir = dir;
    writeStore(store);
    let extraError;
    if (store.extraDir) {
      try {
        writeBackupFiles(store.extraDir, json);
      } catch (error) {
        // Do not throw after a successful local save so photo sync and CSV archives still run.
        extraError = `La sauvegarde locale a réussi, mais la copie externe a échoué : ${asErrorMessage(error)}`;
      }
    }
    // Only the dedicated close save may trigger finishClose, not an earlier in-flight auto-save.
    if (closeController.isCloseRequested() && closing) setImmediate(closeController.finishClose);
    return extraError ? { path: dated, dir, extraError } : { path: dated, dir };
  });

  ipcMain.handle("backup:chooseDir", async (event) => {
    assertTrustedIpc(event);
    const result = await dialog.showOpenDialog(getMainWindow() ?? undefined, {
      title: "Dossier de copie externe",
      properties: ["openDirectory", "createDirectory"],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const store = readStore();
    store.extraDir = result.filePaths[0];
    writeStore(store);
    return store.extraDir;
  });

  ipcMain.handle("backup:clearExtra", async (event) => {
    assertTrustedIpc(event);
    const store = readStore();
    delete store.extraDir;
    writeStore(store);
  });

  ipcMain.handle("backup:info", async (event) => {
    assertTrustedIpc(event);
    const store = readStore();
    return {
      dir: backupDirFrom(store),
      extraDir: store.extraDir || null,
      lastPath: store.lastPath || null,
      lastAt: store.lastAt || null,
    };
  });

  ipcMain.handle("backup:open", async (event) => {
    assertTrustedIpc(event);
    const store = readStore();
    const dir = backupDirFrom(store);
    ensureDir(dir);
    const error = await shell.openPath(dir);
    if (error) throw new Error(`Impossible d'ouvrir le dossier : ${error}`);
    return dir;
  });

  ipcMain.handle("backup:latest", async (event) => {
    assertTrustedIpc(event);
    const file = path.join(backupDirFrom(readStore()), "stockat-dernier.json");
    const json = fs.readFileSync(file, "utf8");
    validateBackupJson(json);
    return json;
  });

  ipcMain.handle("backup:close-failed", async (event, message) => {
    assertTrustedIpc(event);
    closeController.handleCloseFailed(message);
  });

  // Photos are copied once per backup folder (immutable IDs).
  ipcMain.handle("backup:photoIndex", async (event) => {
    assertTrustedIpc(event);
    return commonPhotoIds(photoDirs());
  });

  ipcMain.handle("backup:savePhoto", async (event, id, dataUrl) => {
    assertTrustedIpc(event);
    const match = typeof dataUrl === "string" ? dataUrl.match(/^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/) : null;
    if (!match) throw new TypeError("Photo invalide.");
    const bytes = Buffer.from(match[1], "base64");
    if (bytes.length > MAX_PHOTO_BYTES) throw new RangeError("Photo trop volumineuse.");
    const dirs = photoDirs();
    for (const dir of dirs) {
      try {
        ensureDir(dir);
        const file = photoFile(dir, id);
        if (!fs.existsSync(file)) atomicWrite(file, bytes);
      } catch (error) {
        if (dir === dirs[0]) throw error;
      }
    }
    return true;
  });

  ipcMain.handle("backup:readPhoto", async (event, id) => {
    assertTrustedIpc(event);
    // Fall back to copies on a plugged-in USB drive so restoring on a new PC finds photos.
    return readPhotoFrom(photoDirs(), id) ?? readPhotoFrom(externalPhotoDirsCached(), id);
  });
}

/** Registers guided USB / external disk copy IPC handlers. */
function registerExternalDriveIpc() {
  let externalInitial = null;
  let externalScanKey = "";
  let externalFound = [];

  ipcMain.handle("external:state", async (event) => {
    assertTrustedIpc(event);
    const store = readStore();
    return { lastAt: store.externalLastAt || null, snoozedUntil: store.externalSnoozedUntil || null };
  });

  ipcMain.handle("external:snooze", async (event, until) => {
    assertTrustedIpc(event);
    if (typeof until !== "string" || !Number.isFinite(Date.parse(until))) throw new TypeError("Date invalide.");
    const store = readStore();
    store.externalSnoozedUntil = new Date(until).toISOString();
    writeStore(store);
  });

  // Called once when the copy modal opens so newly plugged drives stay detected across retries.
  ipcMain.handle("external:begin", async (event) => {
    assertTrustedIpc(event);
    externalInitial = external.presentLetters();
    externalScanKey = "";
    externalFound = [];
  });

  ipcMain.handle("external:scan", async (event) => {
    assertTrustedIpc(event);
    const letters = external.presentLetters();
    if (!externalInitial) externalInitial = letters;
    const key = letters.join("");
    if (key !== externalScanKey) {
      const disks = await external.queryDisks();
      if (disks) {
        externalScanKey = key;
        externalFound = external.externalCandidates(
          disks.filter((disk) => letters.includes(disk.letter)),
          externalInitial,
        );
      } else {
        externalFound = external.fallbackCandidates(letters, externalInitial);
      }
    }
    return externalFound;
  });

  ipcMain.handle("external:copy", async (event, letter, json) => {
    assertTrustedIpc(event);
    // Only a drive discovered by this window: the renderer never picks an arbitrary path.
    const disk = externalFound.find((item) => item.letter === letter);
    if (!disk || !external.presentLetters().includes(letter)) {
      throw new Error("Le lecteur n'est plus branché. Rebranchez-le puis réessayez.");
    }
    validateBackupJson(json);
    const sourceDir = backupDirFrom(readStore());
    const root = `${letter}:\\`;
    let dir;
    try {
      const now = (await external.queryDisks())?.find((item) => item.letter === letter);
      const knownFree = now ? now.free : disk.free > 0 ? disk.free : null;
      const needed = await external.neededBytes(json, sourceDir, path.join(root, external.EXTERNAL_FOLDER));
      if (knownFree !== null && knownFree < needed + 5 * 1024 * 1024) {
        throw new Error("Il n'y a pas assez de place sur cette clé. Libérez de la place ou prenez une autre clé.");
      }
      dir = await external.copyToExternal(root, json, sourceDir, writeBackupFiles);
    } catch (error) {
      throw new Error(external.copyErrorMessage(error));
    }
    const store = readStore();
    store.externalLastAt = new Date().toISOString();
    delete store.externalSnoozedUntil;
    writeStore(store);
    return { at: store.externalLastAt, dir };
  });
}

/** Registers UI zoom, auto-update, print, and file-save IPC handlers. */
function registerAppIpc({ getMainWindow, requestUpdateRestart }) {
  ipcMain.handle("ui:zoom", async (event, factor) => {
    assertTrustedIpc(event);
    const value = Number(factor);
    if (!Number.isFinite(value) || value < 0.8 || value > 1.6) throw new RangeError("Zoom invalide.");
    event.sender.setZoomFactor(value);
    return value;
  });

  ipcMain.handle("update:state", async (event) => {
    assertTrustedIpc(event);
    return updater.getState();
  });

  ipcMain.handle("update:check", async (event) => {
    assertTrustedIpc(event);
    return updater.check();
  });

  ipcMain.handle("update:install", async (event) => {
    assertTrustedIpc(event);
    if (updater.getState().status !== "ready") return false;
    requestUpdateRestart();
    return true;
  });

  // Electron has no Chrome print preview: generate an A4 PDF and open it in the system viewer.
  ipcMain.handle("print:preview", async (event) => {
    assertTrustedIpc(event);
    const pdf = await event.sender.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      pageSize: "A4",
    });
    const folder = path.join(app.getPath("temp"), "Stockat");
    ensureDir(folder);
    const file = path.join(folder, `apercu-${stampName()}.pdf`);
    fs.writeFileSync(file, pdf);
    const error = await shell.openPath(file);
    if (error) throw new Error(`Impossible d'ouvrir l'apercu : ${error}`);
    return file;
  });

  ipcMain.handle("print:document", async (event) => {
    assertTrustedIpc(event);
    return new Promise((resolve, reject) => {
      event.sender.print({ silent: false, printBackground: true, copies: 1 }, (success, reason) => {
        if (success || reason === "cancelled") resolve(success);
        else reject(new Error(`Impression impossible : ${reason}`));
      });
    });
  });

  ipcMain.handle("file:save", async (event, filename, content) => {
    assertTrustedIpc(event);
    if (
      typeof filename !== "string" ||
      filename.length === 0 ||
      filename.length > MAX_FILENAME_LENGTH ||
      path.basename(filename) !== filename ||
      !/^[\p{L}\p{N} ._()-]+\.(json|xls)$/iu.test(filename)
    ) {
      throw new TypeError("Nom de fichier non autorise.");
    }
    if (typeof content !== "string") throw new TypeError("Le contenu du fichier doit etre du texte.");
    if (Buffer.byteLength(content, "utf8") > MAX_EXPORT_BYTES) {
      throw new RangeError("Le fichier depasse la taille maximale autorisee (100 Mo).");
    }
    const folder = path.join(app.getPath("documents"), "Stockat");
    ensureDir(folder);
    const result = await dialog.showSaveDialog(getMainWindow() ?? undefined, {
      defaultPath: path.join(folder, filename),
      filters: filename.endsWith(".json")
        ? [{ name: "JSON", extensions: ["json"] }]
        : [{ name: "Excel", extensions: ["xls"] }],
    });
    if (result.canceled || !result.filePath) return null;
    atomicWrite(result.filePath, content);
    return result.filePath;
  });
}

module.exports = {
  registerAppIpc,
  registerBackupIpc,
  registerExternalDriveIpc,
};
