const { app, ipcMain } = require("electron");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { createPhotoLan } = require("./photoLan.cjs");
const { assertTrustedIpc, rendererRoot } = require("./appProtocol.cjs");

/**
 * Registers IPC handlers for the temporary LAN phone-photo server and exposes
 * a stop helper to close the server cleanly on quit.
 */
function registerPhotoLanIpc({ getMainWindow }) {
  let photoLan = null;
  let photoLanStart = null;

  function askPhotoRenderer(channel, payload) {
    const mainWindow = getMainWindow();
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
        const mainWindow = getMainWindow();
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

  return { stopPhotoLan };
}

module.exports = { registerPhotoLanIpc };
