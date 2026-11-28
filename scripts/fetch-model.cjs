const fs = require("fs");
const path = require("path");
const https = require("https");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const MODELS = path.join(ROOT, "models");
const GGUF_URL =
  "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf";
const GGUF_NAME = "qwen2.5-0.5b-instruct-q4_k_m.gguf";
const GGUF_SHA256 = "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db";
const LLAMA_TAG = "b11826";
const LLAMA_ZIP_NAME = `llama-${LLAMA_TAG}-bin-win-cpu-x64.zip`;
const LLAMA_ZIP_URL = `https://github.com/ggml-org/llama.cpp/releases/download/${LLAMA_TAG}/${LLAMA_ZIP_NAME}`;
const LLAMA_ZIP_SHA256 = "117372966031164afee2147c7ec57e1774c9d73746761e1df6f9557c6c14faed";
const KEEP = new Set([GGUF_NAME, "llama-cli.exe", ".gitkeep", "NOTICE.txt"]);

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    const go = (current) => {
      https
        .get(current, { headers: { "user-agent": "stockat-fetch-model" } }, (res) => {
          if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            go(res.headers.location);
            return;
          }
          if (res.statusCode !== 200) {
            file.close();
            fs.rmSync(dest, { force: true });
            reject(new Error(`Telechargement refuse (${res.statusCode}).`));
            return;
          }
          res.pipe(file);
          file.on("finish", () => file.close(resolve));
        })
        .on("error", (error) => {
          file.close();
          fs.rmSync(dest, { force: true });
          reject(error);
        });
    };
    go(url);
  });
}

function walkFor(dir, re) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = walkFor(full, re);
      if (nested) return nested;
    } else if (re.test(entry.name)) {
      return full;
    }
  }
  return null;
}

function extractZip(zipPath, extractDir, attempt = 1) {
  if (process.platform === "win32") {
    // tar.exe (integre a Windows 10+) d'abord, Expand-Archive en secours.
    if (attempt === 1) {
      const tar = spawnSync("tar.exe", ["-xf", zipPath, "-C", extractDir], { encoding: "utf8" });
      if (tar.status === 0) return;
      console.log(`tar.exe a echoue (${tar.stderr || tar.status}), essai avec Expand-Archive.`);
    }
    const powershell = spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        `Expand-Archive -Force -Path "${zipPath}" -DestinationPath "${extractDir}"`,
      ],
      { encoding: "utf8" },
    );
    if (powershell.status !== 0) {
      throw new Error(powershell.stderr || "Impossible d'extraire llama-cli.");
    }
    return;
  }
  const unzip = spawnSync("unzip", ["-o", zipPath, "-d", extractDir], { encoding: "utf8" });
  if (unzip.status !== 0) {
    throw new Error(unzip.stderr || unzip.stdout || "Impossible d'extraire llama-cli.");
  }
}

async function fetchCli() {
  const zipPath = path.join(MODELS, "llama-cli.zip");
  const extractDir = path.join(MODELS, "_llama_extract");
  fs.rmSync(extractDir, { recursive: true, force: true });
  fs.mkdirSync(extractDir, { recursive: true });
  await download(LLAMA_ZIP_URL, zipPath);
  assertSha256(zipPath, LLAMA_ZIP_SHA256);
  extractZip(zipPath, extractDir);
  let found = walkFor(extractDir, /^llama-cli\.exe$/i);
  if (!found) {
    // Sur certaines machines (antivirus, extraction interrompue) le fichier
    // manque apres un premier essai : on reextrait avec l'autre methode.
    console.log("llama-cli.exe introuvable apres extraction, nouvel essai.");
    fs.rmSync(extractDir, { recursive: true, force: true });
    fs.mkdirSync(extractDir, { recursive: true });
    extractZip(zipPath, extractDir, 2);
    found = walkFor(extractDir, /^llama-cli\.exe$/i);
  }
  fs.rmSync(zipPath, { force: true });
  if (!found) {
    const listed = [];
    const list = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) list(full);
        else listed.push(path.relative(extractDir, full));
      }
    };
    list(extractDir);
    console.log(`Fichiers extraits (${listed.length}) : ${listed.filter((name) => /\.exe$/i.test(name)).join(", ")}`);
    throw new Error("llama-cli.exe absent de l'archive.");
  }
  const fromDir = path.dirname(found);
  for (const name of fs.readdirSync(fromDir)) {
    if (!/\.(exe|dll)$/i.test(name)) continue;
    if (/^llama-cli\.exe$/i.test(name) || /\.dll$/i.test(name)) {
      fs.copyFileSync(path.join(fromDir, name), path.join(MODELS, name));
    }
  }
  fs.rmSync(extractDir, { recursive: true, force: true });
}

function fileReady(file, minBytes) {
  try {
    return fs.statSync(file).size >= minBytes;
  } catch {
    return false;
  }
}

function sha256(file) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(file));
  return hash.digest("hex");
}

function assertSha256(file, expected) {
  const actual = sha256(file);
  if (actual !== expected) {
    fs.rmSync(file, { force: true });
    throw new Error(`Empreinte SHA-256 incorrecte pour ${path.basename(file)}.`);
  }
}

function cleanup() {
  for (const name of fs.readdirSync(MODELS)) {
    if (KEEP.has(name) || name.toLowerCase().endsWith(".dll")) continue;
    fs.rmSync(path.join(MODELS, name), { recursive: true, force: true });
  }
}

async function main() {
  fs.mkdirSync(MODELS, { recursive: true });
  const gguf = path.join(MODELS, GGUF_NAME);
  if (fileReady(gguf, 100_000_000) && sha256(gguf) !== GGUF_SHA256) {
    fs.rmSync(gguf, { force: true });
  }
  if (!fileReady(gguf, 100_000_000)) {
    console.log("Telechargement du modele (~400 Mo)...");
    await download(GGUF_URL, gguf);
  }
  assertSha256(gguf, GGUF_SHA256);
  if (!fileReady(path.join(MODELS, "llama-cli.exe"), 4_000)) {
    console.log("Telechargement de llama.cpp...");
    await fetchCli();
  }
  cleanup();
  if (!fileReady(gguf, 100_000_000) || !fileReady(path.join(MODELS, "llama-cli.exe"), 4_000)) {
    throw new Error("Modele ou llama-cli.exe manquant.");
  }
  console.log("Modele local pret dans models/.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
