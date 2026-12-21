const { contextBridge, ipcRenderer } = require("electron");

const MAX_TEXT_LENGTH = 100 * 1024 * 1024;
const MAX_FILENAME_LENGTH = 128;

function checkedText(value, label) {
  if (typeof value !== "string") throw new TypeError(`${label} doit etre du texte.`);
  if (new TextEncoder().encode(value).byteLength > MAX_TEXT_LENGTH) {
    throw new RangeError(`${label} depasse la taille maximale autorisee (100 Mo).`);
  }
  return value;
}

function checkedFilename(filename) {
  if (
    typeof filename !== "string" ||
    filename.length === 0 ||
    filename.length > MAX_FILENAME_LENGTH ||
    /[\\/]/u.test(filename) ||
    !/\.(json|xls)$/iu.test(filename)
  ) {
    throw new TypeError("Nom de fichier non autorise.");
  }
  return filename;
}

const api = Object.freeze({
  saveBackup: (json, options) =>
    ipcRenderer.invoke(
      "backup:save",
      checkedText(json, "La sauvegarde"),
      options && typeof options === "object" ? { closing: Boolean(options.closing) } : undefined,
    ),
  chooseBackupDir: () => ipcRenderer.invoke("backup:chooseDir"),
  clearExtraDir: () => ipcRenderer.invoke("backup:clearExtra"),
  getBackupInfo: () => ipcRenderer.invoke("backup:info"),
  openBackupFolder: () => ipcRenderer.invoke("backup:open"),
  readLatestBackup: () => ipcRenderer.invoke("backup:latest"),
  getExternalCopyState: () => ipcRenderer.invoke("external:state"),
  snoozeExternalCopy: (until) => ipcRenderer.invoke("external:snooze", String(until)),
  beginExternalCopy: () => ipcRenderer.invoke("external:begin"),
  scanExternalDrives: () => ipcRenderer.invoke("external:scan"),
  copyToExternalDrive: (letter, json) =>
    ipcRenderer.invoke("external:copy", String(letter), checkedText(json, "La sauvegarde")),
  reportCloseBackupFailure: (message) =>
    ipcRenderer.invoke("backup:close-failed", typeof message === "string" ? message : ""),
  saveFile: (filename, content) =>
    ipcRenderer.invoke(
      "file:save",
      checkedFilename(filename),
      checkedText(content, "Le contenu du fichier"),
    ),
  previewPrint: () => ipcRenderer.invoke("print:preview"),
  printDocument: () => ipcRenderer.invoke("print:document"),
  backupPhotoIndex: () => ipcRenderer.invoke("backup:photoIndex"),
  backupPhoto: (id, dataUrl) => ipcRenderer.invoke("backup:savePhoto", String(id), checkedText(dataUrl, "La photo")),
  readBackupPhoto: (id) => ipcRenderer.invoke("backup:readPhoto", String(id)),
  archiveRegister: (csv, reason) =>
    ipcRenderer.invoke("register:archive", checkedText(csv, "Le registre"), String(reason)),
  archiveReceipts: (bookCsv, closuresCsv, reason) =>
    ipcRenderer.invoke(
      "receipts:archive",
      checkedText(bookCsv, "Le livre des recettes"),
      checkedText(closuresCsv, "Les clôtures"),
      String(reason),
    ),
  setZoom: (factor) => ipcRenderer.invoke("ui:zoom", Number(factor)),
  getUpdateState: () => ipcRenderer.invoke("update:state"),
  checkForUpdate: () => ipcRenderer.invoke("update:check"),
  installUpdate: () => ipcRenderer.invoke("update:install"),
  onUpdateState: (callback) => {
    if (typeof callback !== "function") throw new TypeError("Rappel invalide.");
    const handler = (_event, state) => callback(state);
    ipcRenderer.on("update:state", handler);
    return () => ipcRenderer.removeListener("update:state", handler);
  },
  photoLanStart: () => ipcRenderer.invoke("photo-lan:start"),
  photoLanStop: () => ipcRenderer.invoke("photo-lan:stop"),
  onPhotoLanRequest: (handler) => {
    if (typeof handler !== "function") throw new TypeError("Gestionnaire invalide.");
    const listener = (_event, message) => {
      Promise.resolve()
        .then(() => handler(message))
        .then(
          (result) => ipcRenderer.send(`photo-lan:reply:${message.id}`, { ok: true, result }),
          (error) =>
            ipcRenderer.send(`photo-lan:reply:${message.id}`, {
              ok: false,
              error: error instanceof Error ? error.message : "Échec.",
            }),
        );
    };
    ipcRenderer.on("photo-lan:request", listener);
    return () => ipcRenderer.removeListener("photo-lan:request", listener);
  },
  onPhotoLanSaved: (handler) => {
    if (typeof handler !== "function") throw new TypeError("Gestionnaire invalide.");
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on("photo-lan:saved", listener);
    return () => ipcRenderer.removeListener("photo-lan:saved", listener);
  },
  webSyncGetConfig: () => ipcRenderer.invoke("webSync:getConfig"),
  webSyncSaveConfig: (input) => ipcRenderer.invoke("webSync:saveConfig", input),
  webSyncClearConfig: () => ipcRenderer.invoke("webSync:clearConfig"),
  webSyncTest: () => ipcRenderer.invoke("webSync:test"),
  webSyncRequest: (req) => ipcRenderer.invoke("webSync:request", req),
  webSyncSetPausedAfterRestore: (paused) => ipcRenderer.invoke("webSync:setPausedAfterRestore", Boolean(paused)),
  webSyncSaveStatus: (status) => ipcRenderer.invoke("webSync:saveStatus", status),
  lanGetState: () => ipcRenderer.invoke("lan:getState"),
  lanStart: () => ipcRenderer.invoke("lan:start"),
  lanStop: () => ipcRenderer.invoke("lan:stop"),
  lanSetAutoStart: (autoStart) => ipcRenderer.invoke("lan:setAutoStart", Boolean(autoStart)),
  lanSetPreventSleep: (preventSleep) => ipcRenderer.invoke("lan:setPreventSleep", Boolean(preventSleep)),
  lanCreatePairing: () => ipcRenderer.invoke("lan:createPairing"),
  lanRevokeDevice: (id) => ipcRenderer.invoke("lan:revokeDevice", String(id)),
  lanRevokeAll: () => ipcRenderer.invoke("lan:revokeAll"),
  lanNotifyChange: () => ipcRenderer.invoke("lan:notifyChange"),
  onLanRequest: (handler) => {
    if (typeof handler !== "function") throw new TypeError("Gestionnaire invalide.");
    const listener = (_event, message) => {
      Promise.resolve()
        .then(() => handler(message))
        .then(
          (result) => ipcRenderer.send(`lan:reply:${message.id}`, { ok: true, result }),
          (error) =>
            ipcRenderer.send(`lan:reply:${message.id}`, {
              ok: false,
              status: Number(error?.status) || 400,
              error: error instanceof Error ? error.message : "Échec.",
            }),
        );
    };
    ipcRenderer.on("lan:request", listener);
    return () => ipcRenderer.removeListener("lan:request", listener);
  },
});

contextBridge.exposeInMainWorld("stockat", api);

ipcRenderer.on("app:before-close", () => {
  window.dispatchEvent(new Event("stockat:before-close"));
});

ipcRenderer.on("app:close-cancelled", () => {
  window.dispatchEvent(new Event("stockat:close-cancelled"));
});
