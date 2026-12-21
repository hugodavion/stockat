const { app, ipcMain, powerSaveBlocker } = require("electron");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { assertTrustedIpc, rendererRoot } = require("./appProtocol.cjs");
const { createLanAccessServer, createLanSessionStore } = require("./lanAccess.cjs");

/**
 * Registers IPC handlers for the full-feature LAN mobile/tablet server.
 * Delegates state reads, photos, backup exports, and whitelisted RPCs to the
 * PC main renderer window (single Dexie source of truth).
 */
function registerLanAccessIpc({ getMainWindow, setBackgroundThrottling }) {
  const store = createLanSessionStore(path.join(app.getPath("userData"), "lan-access.json"));
  const pairHtml = fs.readFileSync(path.join(__dirname, "lan-pair.html"), "utf8");
  const devUrl = !app.isPackaged ? process.env.STOCKAT_DEV_URL || "" : "";
  const staticRoot = !devUrl && fs.existsSync(path.join(rendererRoot(), "index.html")) ? rendererRoot() : "";

  function askHost(channel, payload, timeoutMs = 25_000) {
    const mainWindow = getMainWindow();
    if (!mainWindow || mainWindow.isDestroyed()) {
      return Promise.reject(Object.assign(new Error("Stockat n’est pas prêt sur l’ordinateur."), { status: 503 }));
    }
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        ipcMain.removeAllListeners(`lan:reply:${id}`);
        reject(Object.assign(new Error("L’ordinateur a mis trop de temps à répondre."), { status: 504 }));
      }, timeoutMs);
      ipcMain.once(`lan:reply:${id}`, (event, message) => {
        clearTimeout(timer);
        try {
          assertTrustedIpc(event);
        } catch (error) {
          reject(error);
          return;
        }
        if (!message || message.ok !== true) {
          reject(
            Object.assign(new Error(message?.error || "Échec sur l’ordinateur."), {
              status: Number(message?.status) || 400,
            }),
          );
          return;
        }
        resolve(message.result);
      });
      try {
        mainWindow.webContents.send("lan:request", { id, channel, payload });
      } catch (error) {
        clearTimeout(timer);
        ipcMain.removeAllListeners(`lan:reply:${id}`);
        reject(error);
      }
    });
  }

  let serverRunning = false;
  let sleepBlockerId = null;

  function syncSleepBlocker() {
    const shouldBlock = serverRunning && Boolean(store.read().preventSleep);
    if (shouldBlock && sleepBlockerId === null) {
      sleepBlockerId = powerSaveBlocker.start("prevent-app-suspension");
    } else if (!shouldBlock && sleepBlockerId !== null) {
      if (powerSaveBlocker.isStarted(sleepBlockerId)) {
        powerSaveBlocker.stop(sleepBlockerId);
      }
      sleepBlockerId = null;
    }
  }

  const server = createLanAccessServer({
    store,
    pairHtml,
    staticRoot,
    devUrl,
    onRunningChange: (running) => {
      serverRunning = Boolean(running);
      syncSleepBlocker();
      if (setBackgroundThrottling) setBackgroundThrottling(running);
    },
    onState: () => askHost("state", null, 15_000),
    onPhoto: (photoId) => askHost("photo", { photoId }, 15_000),
    onBackup: () => askHost("backup", null, 60_000),
    onRpc: async (method, args) => {
      try {
        const result = await askHost("rpc", { method, args }, 25_000);
        return { ok: true, result };
      } catch (error) {
        return {
          ok: false,
          status: Number(error?.status) || 400,
          error: error instanceof Error ? error.message : "Erreur.",
        };
      }
    },
  });

  ipcMain.handle("lan:getState", (event) => {
    assertTrustedIpc(event);
    return server.info();
  });
  ipcMain.handle("lan:start", async (event) => {
    assertTrustedIpc(event);
    return server.start();
  });
  ipcMain.handle("lan:stop", async (event) => {
    assertTrustedIpc(event);
    return server.stop({ persistDisabled: true });
  });
  ipcMain.handle("lan:setAutoStart", (event, autoStart) => {
    assertTrustedIpc(event);
    return server.setAutoStart(Boolean(autoStart));
  });
  ipcMain.handle("lan:setPreventSleep", (event, preventSleep) => {
    assertTrustedIpc(event);
    const next = server.setPreventSleep(Boolean(preventSleep));
    syncSleepBlocker();
    return next;
  });
  ipcMain.handle("lan:createPairing", (event) => {
    assertTrustedIpc(event);
    return server.createPairing();
  });
  ipcMain.handle("lan:revokeDevice", (event, id) => {
    assertTrustedIpc(event);
    return server.revokeDevice(String(id));
  });
  ipcMain.handle("lan:revokeAll", (event) => {
    assertTrustedIpc(event);
    return server.revokeAll();
  });
  ipcMain.handle("lan:notifyChange", (event) => {
    assertTrustedIpc(event);
    server.notifyChange();
  });

  return {
    startIfAuto: async () => {
      if (store.read().autoStart) await server.start();
    },
    stop: () => server.stop({ persistDisabled: false }),
    notifyChange: () => server.notifyChange(),
  };
}

module.exports = { registerLanAccessIpc };
