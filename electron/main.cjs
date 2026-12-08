const { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, shell } = require("electron");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
const { createPhotoLan } = require("./photoLan.cjs");
const updater = require("./updater.cjs");
const { backupsToDelete } = require("./backupRetention.cjs");
const { commonPhotoIds } = require("./photoIndex.cjs");
const { REGISTER_REASONS, writeReceiptsArchive, writeRegisterArchive } = require("./registerArchiveFiles.cjs");
const external = require("./externalDrives.cjs");

const MAX_BACKUP_BYTES = 100 * 1024 * 1024;
const MAX_EXPORT_BYTES = 100 * 1024 * 1024;
const MAX_FILENAME_LENGTH = 128;
const CLOSE_BACKUP_TIMEOUT_MS = 10_000;
const LOCAL_ORIGIN = "stockat://app";
const CSP = [
  "default-src 'self'",
  "base-uri 'none'",
  "connect-src 'self'",
  "font-src 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "img-src 'self' data: blob:",
  "media-src 'none'",
  "object-src 'none'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
].join("; ");

protocol.registerSchemesAsPrivileged([
  {
    scheme: "stockat",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: false,
      stream: true,
    },
  },
]);

let mainWindow = null;
let restartForUpdate = false;
const PHOTO_ID = /^[A-Za-z0-9-]{8,80}$/;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
let closeRequested = false;
let closeAllowed = false;
let closeTimer = null;
let latestBackupJson = null;
let photoLan = null;
let photoLanStart = null;

function asErrorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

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
      // Le fichier temporaire peut ne pas avoir ete cree.
    }
    throw error;
  }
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

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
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

function rendererRoot() {
  return path.join(app.getAppPath(), "out");
}

function isInside(root, file) {
  const rel = path.relative(root, file);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function resolveStatic(root, urlPath) {
  let clean = "/";
  try {
    clean = decodeURIComponent((urlPath || "/").split("?")[0]);
  } catch {
    clean = "/";
  }
  const relative = clean.replace(/\\/g, "/").replace(/^\/+/, "");
  if (relative.split("/").includes("..")) return null;
  const candidates = relative
    ? [path.join(root, relative), path.join(root, `${relative}.html`), path.join(root, relative, "index.html")]
    : [path.join(root, "index.html")];
  for (const file of candidates) {
    const resolved = path.resolve(file);
    if (isInside(root, resolved) && fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      return resolved;
    }
  }
  const isAsset = relative.startsWith("_next/") || path.extname(relative) !== "";
  if (isAsset) return null;
  const fallback = path.join(root, "404.html");
  if (fs.existsSync(fallback)) return fallback;
  return path.join(root, "index.html");
}

function registerAppProtocol() {
  const root = rendererRoot();
  protocol.handle("stockat", async (request) => {
    try {
      const url = new URL(request.url);
      const file = resolveStatic(root, url.pathname);
      if (!file) {
        return new Response("Introuvable", {
          status: 404,
          headers: { "content-type": "text/plain; charset=utf-8" },
        });
      }
      const response = await net.fetch(pathToFileURL(file).toString());
      const headers = new Headers(response.headers);
      headers.set("Content-Security-Policy", CSP);
      headers.set("Cross-Origin-Opener-Policy", "same-origin");
      headers.set("Cross-Origin-Embedder-Policy", "require-corp");
      headers.set("X-Content-Type-Options", "nosniff");
      headers.set("Referrer-Policy", "no-referrer");
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    } catch {
      return new Response("Erreur", {
        status: 500,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }
  });
}

function allowedRendererUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    const devUrl = !app.isPackaged ? process.env.STOCKAT_DEV_URL : "";
    if (devUrl) {
      return url.origin === new URL(devUrl).origin;
    }
    return (
      `${url.protocol}//${url.hostname}` === LOCAL_ORIGIN &&
      !url.username &&
      !url.password &&
      !url.port
    );
  } catch {
    return false;
  }
}

function assertTrustedIpc(event) {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame || !allowedRendererUrl(frame.url)) {
    throw new Error("Appel refuse depuis une origine non autorisee.");
  }
}

function installSessionSecurity(window) {
  const { session } = window.webContents;
  session.setPermissionCheckHandler(() => false);
  session.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  session.setDevicePermissionHandler(() => false);
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-attach-webview", (event) => event.preventDefault());
  window.webContents.on("will-navigate", (event, targetUrl) => {
    if (!allowedRendererUrl(targetUrl)) event.preventDefault();
  });
}

function finishClose() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (closeTimer) clearTimeout(closeTimer);
  closeTimer = null;
  closeAllowed = true;
  mainWindow.close();
}

function writeCachedBackupAtClose() {
  if (!latestBackupJson) return;
  const store = readStore();
  const dir = backupDirFrom(store);
  const dated = writeBackupFiles(dir, latestBackupJson);
  if (store.extraDir) {
    try {
      writeBackupFiles(store.extraDir, latestBackupJson);
    } catch {
      // Unplugged external drive: the local backup succeeded, do not block metadata update.
    }
  }
  store.lastPath = dated;
  store.lastAt = new Date().toISOString();
  store.backupDir = dir;
  writeStore(store);
}

function requestFinalBackup() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send("app:before-close");
  closeTimer = setTimeout(() => {
    try {
      writeCachedBackupAtClose();
    } catch (error) {
      dialog.showErrorBox(
        "Sauvegarde impossible",
        `La sauvegarde de fermeture a echoue.\n${asErrorMessage(error)}`,
      );
    } finally {
      finishClose();
    }
  }, CLOSE_BACKUP_TIMEOUT_MS);
}

function windowIconPath() {
  const candidates = [
    path.join(rendererRoot(), "logo.png"),
    path.join(app.getAppPath(), "public", "logo.png"),
    path.join(app.getAppPath(), "build", "icon.png"),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

function createWindow(url) {
  mainWindow = new BrowserWindow({
    title: "Stockat",
    icon: windowIconPath(),
    width: 1320,
    height: 860,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: "#efe6d8",
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });
  installSessionSecurity(mainWindow);
  mainWindow.once("ready-to-show", () => {
    mainWindow.setMenuBarVisibility(false);
    mainWindow.maximize();
    mainWindow.show();
    mainWindow.focus();
  });
  mainWindow.on("page-title-updated", (event) => {
    event.preventDefault();
    mainWindow.setTitle("Stockat");
  });
  mainWindow.webContents.on("did-fail-load", (_event, code, desc, failedUrl) => {
    dialog.showErrorBox("Stockat", `La fenetre n'a pas pu s'ouvrir.\n${desc}\n${failedUrl || ""} (${code})`);
  });
  mainWindow.on("close", (event) => {
    if (closeAllowed) return;
    // Always prevent closing while the final backup is running (even on a double click on X).
    event.preventDefault();
    if (closeRequested) return;
    closeRequested = true;
    requestFinalBackup();
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  return mainWindow.loadURL(url);
}

async function boot() {
  const devUrl = !app.isPackaged ? process.env.STOCKAT_DEV_URL : "";
  if (devUrl) {
    await createWindow(devUrl);
    return;
  }
  const root = rendererRoot();
  if (!fs.existsSync(path.join(root, "index.html"))) {
    dialog.showErrorBox(
      "Stockat",
      "Les fichiers de l'application sont introuvables. Relancez l'installation.",
    );
    app.quit();
    return;
  }
  registerAppProtocol();
  await createWindow("stockat://app/");
}

// Archive of the purchase register (CSV with chained fingerprints, built by the
// page), see registerArchiveFiles.cjs. Never deleted by Stockat.
const MAX_REGISTER_BYTES = 20 * 1024 * 1024;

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
  latestBackupJson = json;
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
  if (closeRequested && closing) setImmediate(finishClose);
  return extraError ? { path: dated, dir, extraError } : { path: dated, dir };
});

ipcMain.handle("backup:chooseDir", async (event) => {
  assertTrustedIpc(event);
  const result = await dialog.showOpenDialog(mainWindow ?? undefined, {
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

// Guided copy on a USB key or an external disk (see externalDrives.cjs).
// Letters mounted when the window opened: a disk appearing after is the one just plugged in.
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

// Called once when the copy window opens ("Réessayer" keeps the same starting point,
// so a disk plugged in meanwhile is still seen as just plugged in).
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
  // PowerShell takes about a second: ask it again only when a drive came or went.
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
      // PowerShell failed (policy, timeout): offer the letters that appeared, and ask
      // PowerShell again at the next scan instead of keeping an empty answer.
      externalFound = external.fallbackCandidates(letters, externalInitial);
    }
  }
  return externalFound;
});

ipcMain.handle("external:copy", async (event, letter, json) => {
  assertTrustedIpc(event);
  // Only a drive this window found: the renderer never picks an arbitrary path.
  const disk = externalFound.find((item) => item.letter === letter);
  if (!disk || !external.presentLetters().includes(letter)) {
    throw new Error("Le lecteur n'est plus branché. Rebranchez-le puis réessayez.");
  }
  validateBackupJson(json);
  const sourceDir = backupDirFrom(readStore());
  const root = `${letter}:\\`;
  let dir;
  try {
    // Free space asked again now: another key may have taken the same letter since the scan.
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
  // Read again: the automatic backups may have written the store during the copy.
  const store = readStore();
  store.externalLastAt = new Date().toISOString();
  delete store.externalSnoozedUntil;
  writeStore(store);
  return { at: store.externalLastAt, dir };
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
  if (!closeRequested) return;
  if (closeTimer) clearTimeout(closeTimer);
  closeTimer = null;
  const choice = dialog.showMessageBoxSync(mainWindow ?? undefined, {
    type: "warning",
    title: "Sauvegarde impossible",
    message: "La sauvegarde finale n’a pas pu être créée.",
    detail: typeof message === "string" ? message.slice(0, 2_000) : "",
    buttons: ["Rester dans Stockat", "Quitter sans nouvelle sauvegarde"],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  if (choice === 1) {
    try {
      writeCachedBackupAtClose();
    } catch {
      // L’utilisateur a explicitement choisi de quitter.
    }
    finishClose();
  } else {
    closeRequested = false;
    restartForUpdate = false;
  }
});

function askPhotoRenderer(channel, payload) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return Promise.reject(new Error("Stockat n'est pas prêt."));
  }
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ipcMain.removeAllListeners(`photo-lan:reply:${id}`);
      reject(new Error("Le registre n'a pas répondu."));
    }, 12_000);
    ipcMain.once(`photo-lan:reply:${id}`, (event, message) => {
      clearTimeout(timer);
      try {
        assertTrustedIpc(event);
      } catch (error) {
        reject(error);
        return;
      }
      if (!message || message.ok !== true) reject(new Error(message?.error || "Échec."));
      else resolve(message.result);
    });
    mainWindow.webContents.send("photo-lan:request", { id, channel, payload });
  });
}

function stopPhotoLan() {
  const current = photoLan;
  const pending = photoLanStart;
  photoLan = null;
  return Promise.resolve(pending)
    .catch(() => undefined)
    .then(() => {
      const running = current || photoLan;
      photoLan = null;
      return running ? running.stop() : undefined;
    });
}

ipcMain.handle("photo-lan:start", async (event) => {
  assertTrustedIpc(event);
  if (photoLan?.info()) return photoLan.info();
  if (photoLanStart) return photoLanStart;
  const html = fs.readFileSync(path.join(__dirname, "phone-photo.html"), "utf8");
  const faviconPath = [path.join(rendererRoot(), "favicon.svg"), path.join(app.getAppPath(), "public", "favicon.svg")]
    .find((candidate) => fs.existsSync(candidate));
  const faviconSvg = faviconPath ? fs.readFileSync(faviconPath, "utf8") : "";
  const session = createPhotoLan({
    port: 47321,
    html,
    faviconSvg,
    getItems: () => askPhotoRenderer("list", null),
    getPhoto: (id) => askPhotoRenderer("photo", { id }),
    savePhoto: (id, file) =>
      askPhotoRenderer("save", {
        id,
        type: file.type,
        data: file.buffer.toString("base64"),
      }),
    onSaved: (result) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("photo-lan:saved", result);
    },
  });
  photoLanStart = session
    .start()
    .then((info) => {
      photoLan = session;
      return info;
    })
    .catch(async (error) => {
      await session.stop();
      throw error;
    })
    .finally(() => {
      photoLanStart = null;
    });
  return photoLanStart;
});

ipcMain.handle("photo-lan:stop", async (event) => {
  assertTrustedIpc(event);
  await stopPhotoLan();
});

// Taille du texte : zoom de toute la fenetre (comme Ctrl +), mise en page conservee.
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
  restartForUpdate = true;
  // Passe par la fermeture normale : sauvegarde finale, puis installation (will-quit).
  setImmediate(() => mainWindow?.close());
  return true;
});

function sendUpdateState(state) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("update:state", state);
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

// Les photos sont copiees une seule fois dans le dossier de sauvegarde
// (elles ne changent jamais : une nouvelle photo a un nouvel identifiant).
// Photos already copied to every backup folder: the others are sent again (see photoIndex.cjs).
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
  for (const dir of photoDirs()) {
    try {
      ensureDir(dir);
      const file = photoFile(dir, id);
      if (!fs.existsSync(file)) atomicWrite(file, bytes);
    } catch (error) {
      if (dir === photoDirs()[0]) throw error;
    }
  }
  return true;
});

// Photo folders of the copies on the drives plugged in, looked up once a minute at most:
// checking every drive letter for each photo of a restore would be slow.
let externalPhotoCache = { at: 0, dirs: [] };
function externalPhotoDirsCached() {
  // Refresh after 60 s, or after 2 s when no USB backup folder was found (e.g. drive plugged in just before restore).
  const ttl = externalPhotoCache.dirs.length ? 60_000 : 2_000;
  if (Date.now() - externalPhotoCache.at > ttl) {
    externalPhotoCache = { at: Date.now(), dirs: external.externalPhotoDirs(external.presentLetters()) };
  }
  return externalPhotoCache.dirs;
}

/** A photo from the first folder holding it, or null. */
function readPhotoFrom(dirs, id) {
  for (const dir of dirs) {
    try {
      const bytes = fs.readFileSync(photoFile(dir, id));
      if (bytes.length > MAX_PHOTO_BYTES) continue;
      return `data:image/jpeg;base64,${bytes.toString("base64")}`;
    } catch {
      /* photo absente de ce dossier */
    }
  }
  return null;
}

ipcMain.handle("backup:readPhoto", async (event, id) => {
  assertTrustedIpc(event);
  // Then the copies on a USB key: restoring on a new computer from the key finds its photos.
  return readPhotoFrom(photoDirs(), id) ?? readPhotoFrom(externalPhotoDirsCached(), id);
});

// Electron n'a pas l'apercu d'impression de Chrome : window.print() ouvre
// directement la boite Windows. On genere donc un PDF (styles @media print)
// et on l'ouvre dans le lecteur PDF du systeme pour servir d'apercu.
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
  const result = await dialog.showSaveDialog(mainWindow ?? undefined, {
    defaultPath: path.join(folder, filename),
    filters: filename.endsWith(".json")
      ? [{ name: "JSON", extensions: ["json"] }]
      : [{ name: "Excel", extensions: ["xls"] }],
  });
  if (result.canceled || !result.filePath) return null;
  atomicWrite(result.filePath, content);
  return result.filePath;
});

// Conservé pour retrouver le profil et le registre des versions précédentes.
app.setPath("userData", path.join(app.getPath("appData"), "Le Comptoir"));
app.setName("Stockat");
app.setAppUserModelId("fr.hugodavion.stockat");

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    await boot();
    updater.start(sendUpdateState);
  });
  app.on("before-quit", () => {
    void stopPhotoLan();
  });
  app.on("window-all-closed", () => app.quit());
  // Une mise a jour telechargee s'installe a la fermeture (sauvegarde deja faite).
  // Si l'utilisateur a clique « Redemarrer », Stockat se relance tout seul.
  app.on("will-quit", () => {
    updater.installIfReady(restartForUpdate);
  });
}
