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
  saveBackup: (json) => ipcRenderer.invoke("backup:save", checkedText(json, "La sauvegarde")),
  chooseBackupDir: () => ipcRenderer.invoke("backup:chooseDir"),
  clearExtraDir: () => ipcRenderer.invoke("backup:clearExtra"),
  getBackupInfo: () => ipcRenderer.invoke("backup:info"),
  openBackupFolder: () => ipcRenderer.invoke("backup:open"),
  readLatestBackup: () => ipcRenderer.invoke("backup:latest"),
  reportCloseBackupFailure: (message) =>
    ipcRenderer.invoke("backup:close-failed", typeof message === "string" ? message : ""),
  saveFile: (filename, content) =>
    ipcRenderer.invoke(
      "file:save",
      checkedFilename(filename),
      checkedText(content, "Le contenu du fichier"),
    ),
  completeLocal: (prompt) => {
    if (typeof prompt !== "string" || prompt.length === 0 || prompt.length > 8_000) {
      throw new TypeError("Prompt invalide.");
    }
    return ipcRenderer.invoke("llm:local", prompt);
  },
  localLlmReady: () => ipcRenderer.invoke("llm:ready"),
});

contextBridge.exposeInMainWorld("stockat", api);

ipcRenderer.on("app:before-close", () => {
  window.dispatchEvent(new Event("stockat:before-close"));
});
