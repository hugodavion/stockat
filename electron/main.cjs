const { app, BrowserWindow, Menu, dialog } = require("electron");
const fs = require("fs");
const path = require("path");
const {
  installSessionSecurity,
  registerAppProtocol,
  registerPrivilegedScheme,
  rendererRoot,
} = require("./appProtocol.cjs");
const {
  asErrorMessage,
  backupDirFrom,
  readStore,
  writeBackupFiles,
  writeStore,
} = require("./backupStorage.cjs");
const {
  registerAppIpc,
  registerBackupIpc,
  registerExternalDriveIpc,
} = require("./ipcHandlers.cjs");
const { registerPhotoLanIpc } = require("./photoLanIpc.cjs");
const { registerLanAccessIpc } = require("./lanAccessIpc.cjs");
const { registerWebSyncIpc } = require("./webSync.cjs");
const { acquireSingleInstanceLockWithRetry, shouldTakeover } = require("./singleInstance.cjs");
const updater = require("./updater.cjs");

const CLOSE_BACKUP_TIMEOUT_MS = 10_000;

registerPrivilegedScheme();

let mainWindow = null;
let restartForUpdate = false;
let takeoverClosing = false;
let closeRequested = false;
let closeAllowed = false;
let closeTimer = null;
let latestBackupJson = null;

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
      if (!takeoverClosing) {
        dialog.showErrorBox(
          "Sauvegarde impossible",
          `La sauvegarde de fermeture a echoue.\n${asErrorMessage(error)}`,
        );
      }
    } finally {
      finishClose();
    }
  }, CLOSE_BACKUP_TIMEOUT_MS);
}

function handleCloseFailed(message) {
  if (!closeRequested) return;
  if (closeTimer) clearTimeout(closeTimer);
  closeTimer = null;
  if (takeoverClosing) {
    // Never stall an automated takeover (--updated / --force-run) on a modal dialog.
    try {
      writeCachedBackupAtClose();
    } catch {
      // Fallback cache write failed; still yield the single-instance lock.
    }
    finishClose();
    return;
  }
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
      // User explicitly chose to exit without a fresh backup.
    }
    finishClose();
  } else {
    closeRequested = false;
    restartForUpdate = false;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("app:close-cancelled");
    }
  }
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

function sendUpdateState(state) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("update:state", state);
}

const getMainWindow = () => mainWindow;

registerBackupIpc({
  getMainWindow,
  closeController: {
    finishClose,
    handleCloseFailed,
    isCloseRequested: () => closeRequested,
    setLatestBackupJson: (json) => {
      latestBackupJson = json;
    },
  },
});
registerExternalDriveIpc();
registerAppIpc({
  getMainWindow,
  requestUpdateRestart: () => {
    restartForUpdate = true;
    // Normal close flow: final backup runs first, then will-quit installs the update.
    setImmediate(() => mainWindow?.close());
  },
});
const { stopPhotoLan } = registerPhotoLanIpc({ getMainWindow });
const lanAccess = registerLanAccessIpc({ getMainWindow, setBackgroundThrottling });
registerWebSyncIpc();

// Kept unchanged so existing users keep their profile and IndexedDB database.
app.setPath("userData", path.join(app.getPath("appData"), "Le Comptoir"));
app.setName("Stockat");
app.setAppUserModelId("fr.hugodavion.stockat");

const takeoverLaunch = shouldTakeover(process.argv);

function setBackgroundThrottling(disabled) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.setBackgroundThrottling(!disabled);
  }
}

async function startMain() {
  const gotLock = await acquireSingleInstanceLockWithRetry(app, { takeover: takeoverLaunch });
  if (!gotLock) {
    app.quit();
    return;
  }
  app.on("second-instance", (_event, commandLine) => {
    if (shouldTakeover(commandLine)) {
      if (!mainWindow || mainWindow.isDestroyed()) {
        app.quit();
        return;
      }
      takeoverClosing = true;
      if (!closeRequested) mainWindow.close();
      return;
    }
    if (!mainWindow || mainWindow.isDestroyed()) {
      void boot();
      return;
    }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  await app.whenReady();
  Menu.setApplicationMenu(null);
  await boot();
  void lanAccess.startIfAuto().catch(() => {});
  updater.start(sendUpdateState);
  app.on("before-quit", () => {
    void stopPhotoLan();
    void lanAccess.stop();
  });
  app.on("window-all-closed", () => app.quit());
  // A downloaded update installs on exit (final backup already completed).
  app.on("will-quit", () => {
    updater.installIfReady(restartForUpdate);
  });
}

void setBackgroundThrottling;
void startMain();
