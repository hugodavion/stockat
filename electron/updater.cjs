// Mise a jour automatique de Stockat.
//
// Le paquet n'embarque pas node_modules : plutot que electron-updater, on
// utilise le format standard d'electron-builder (latest.yml publie a cote de
// l'installateur) avec les modules integres d'Electron et de Node.
//
// 1. Au demarrage puis toutes les 6 h : lecture de <feed>/latest.yml.
// 2. Version plus recente : telechargement de l'installateur dans le dossier
//    temporaire, verification de l'empreinte SHA-512 annoncee.
// 3. Le logiciel affiche « Mise a jour prete ». A la demande de l'utilisateur
//    (ou a la prochaine fermeture), la sauvegarde de fermeture est faite puis
//    l'installateur est lance en mode silencieux et relance Stockat.
const { app, net } = require("electron");
const { spawn } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { cleanOldInstallers } = require("./updateCleanup.cjs");

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const FIRST_CHECK_DELAY_MS = 15 * 1000;
const MAX_INSTALLER_BYTES = 1024 * 1024 * 1024;

// progress : pourcentage du telechargement (0 a 100), null hors telechargement.
let state = { status: "idle", version: null, error: null, progress: null };
let installerPath = null;
let listener = () => {};
let timer = null;

/** Folder in the Windows temp directory where installers are downloaded. */
function downloadFolder() {
  return path.join(app.getPath("temp"), "Stockat-maj");
}

function feedUrl() {
  // Allow overriding the update feed only in unpackaged dev builds.
  if (!app.isPackaged && process.env.STOCKAT_UPDATE_FEED) return process.env.STOCKAT_UPDATE_FEED;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(app.getAppPath(), "package.json"), "utf8"));
    const url = typeof pkg.updateFeed === "string" ? pkg.updateFeed : "";
    if (app.isPackaged && url && !/^https:\/\//i.test(url)) return "";
    return url;
  } catch {
    return "";
  }
}

function setState(next) {
  state = { ...state, ...next };
  listener(state);
}

/** Compare deux versions "1.2.3" (les suffixes -beta sont ignores). */
function isNewer(remote, local) {
  const parse = (value) =>
    String(value)
      .split("-")[0]
      .split(".")
      .map((part) => Number.parseInt(part, 10) || 0);
  const a = parse(remote);
  const b = parse(local);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return false;
}

/** Lecture minimale du latest.yml d'electron-builder (cles de premier niveau). */
function parseLatestYml(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^([A-Za-z0-9]+):\s*['"]?(.*?)['"]?\s*$/);
    if (match) out[match[1]] = match[2];
    // La taille n'existe que dans la liste "files" (indentee) : sert au pourcentage.
    const size = line.match(/^\s+size:\s*(\d+)\s*$/);
    if (size && !out.size) out.size = size[1];
  }
  if (!out.version || !out.path || !out.sha512) throw new Error("Fichier de mise a jour incomplet.");
  if (path.basename(out.path) !== out.path || !/\.exe$/i.test(out.path)) {
    throw new Error("Nom d'installateur inattendu.");
  }
  return out;
}

function updatesSupported() {
  // Pas de mise a jour en developpement ni pour la version portable (pas d'installateur).
  return app.isPackaged && process.platform === "win32" && !process.env.PORTABLE_EXECUTABLE_DIR && Boolean(feedUrl());
}

async function download(url, file, expectedSha512, expectedSize, onProgress) {
  const response = await net.fetch(url, { cache: "no-store", signal: AbortSignal.timeout(180_000) });
  if (!response.ok || !response.body) throw new Error(`Telechargement impossible (${response.status}).`);
  // Taille totale pour le pourcentage : en-tete HTTP, sinon celle annoncee par latest.yml.
  const total = Number(response.headers.get("content-length")) || Number(expectedSize) || 0;
  let lastPercent = -1;
  const hash = crypto.createHash("sha512");
  const temp = `${file}.part`;
  const out = fs.createWriteStream(temp);
  let writeError = null;
  out.on("error", (err) => {
    writeError = err;
  });
  let size = 0;
  try {
    const reader = response.body.getReader();
    for (;;) {
      if (writeError) throw writeError;
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_INSTALLER_BYTES) throw new Error("Installateur trop volumineux.");
      hash.update(value);
      if (total > 0) {
        // On ne previent l'interface qu'a chaque point de pourcentage, pas a chaque paquet.
        // 99 au plus : 100 n'est annonce qu'une fois l'empreinte verifiee.
        const percent = Math.min(99, Math.floor((size / total) * 100));
        if (percent !== lastPercent) {
          lastPercent = percent;
          onProgress(percent);
        }
      }
      if (!out.write(Buffer.from(value))) {
        await new Promise((resolve, reject) => {
          if (writeError) {
            reject(writeError);
            return;
          }
          const onDrain = () => {
            out.off("error", onErr);
            resolve();
          };
          const onErr = (err) => {
            out.off("drain", onDrain);
            reject(err);
          };
          out.once("drain", onDrain);
          out.once("error", onErr);
        });
      }
    }
    if (writeError) throw writeError;
    await new Promise((resolve, reject) => out.end((error) => (error ? reject(error) : resolve())));
  } catch (error) {
    out.destroy();
    try {
      fs.rmSync(temp, { force: true });
    } catch {
      // On Windows the handle may take a tick to close; the next attempt overwrites .part.
    }
    throw error;
  }
  if (hash.digest("base64") !== expectedSha512) {
    try {
      fs.rmSync(temp, { force: true });
    } catch {
      /* ignore cleanup error */
    }
    throw new Error("Empreinte de l'installateur incorrecte : mise a jour ignoree.");
  }
  fs.renameSync(temp, file);
}

async function check() {
  // One check at a time: a second one (button in Réglages) used to write the same
  // installer file and break the download in progress.
  if (!updatesSupported() || ["checking", "downloading", "ready"].includes(state.status)) return state;
  const base = feedUrl().replace(/\/+$/, "");
  try {
    setState({ status: "checking", error: null });
    const response = await net.fetch(`${base}/latest.yml`, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`Serveur de mise a jour indisponible (${response.status}).`);
    const latest = parseLatestYml(await response.text());
    if (!isNewer(latest.version, app.getVersion())) {
      setState({ status: "up-to-date", version: latest.version, progress: null });
      return state;
    }
    setState({ status: "downloading", version: latest.version, progress: 0 });
    const folder = downloadFolder();
    fs.mkdirSync(folder, { recursive: true });
    const file = path.join(folder, latest.path);
    // A 100 MB download can be cut by a network hiccup: up to 3 tries before giving up.
    for (let attempt = 1; ; attempt += 1) {
      try {
        await download(`${base}/${encodeURIComponent(latest.path)}`, file, latest.sha512, latest.size, (progress) =>
          setState({ progress }),
        );
        break;
      } catch (error) {
        if (attempt >= 3) throw error;
        await new Promise((resolve) => setTimeout(resolve, attempt * 5000));
      }
    }
    installerPath = file;
    // Older installers are useless once a newer one is verified: free the space, keep this one.
    cleanOldInstallers(folder, file);
    setState({ status: "ready", version: latest.version, progress: 100 });
  } catch (error) {
    // Hors ligne ou serveur absent : on reessaiera plus tard, sans gener l'utilisateur.
    setState({ status: "error", progress: null, error: error instanceof Error ? error.message : String(error) });
  }
  return state;
}

function start(onChange) {
  listener = onChange;
  if (!updatesSupported()) {
    setState({ status: "unsupported" });
    return;
  }
  // At start nothing is waiting to be installed, so every installer left by a
  // previous update (already applied) can go. Shop data is not in this folder.
  cleanOldInstallers(downloadFolder());
  setTimeout(() => void check(), FIRST_CHECK_DELAY_MS);
  timer = setInterval(() => void check(), CHECK_EVERY_MS);
}

/** A appeler une fois la fenetre fermee (sauvegarde faite) : lance l'installateur. */
function installIfReady(relaunch) {
  if (!installerPath || !fs.existsSync(installerPath)) return false;
  if (timer) clearInterval(timer);
  // --updated : l'installateur NSIS d'electron-builder reprend le dossier
  // d'installation existant ; /S : silencieux ; --force-run : relance Stockat.
  const args = ["--updated", "/S"];
  if (relaunch) args.push("--force-run");
  const child = spawn(installerPath, args, {
    detached: true,
    stdio: "ignore",
  });
  // Guard against unhandled error events (e.g. antivirus blocking the installer during will-quit).
  child.on("error", () => {});
  child.unref();
  installerPath = null;
  return true;
}

module.exports = { start, check, installIfReady, getState: () => state, isNewer, parseLatestYml };
