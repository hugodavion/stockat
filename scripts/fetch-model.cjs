const fs = require("fs");
const path = require("path");
const https = require("https");
const { spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const MODELS = path.join(ROOT, "models");
const GGUF_URL =
  "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf";
const GGUF_NAME = "qwen2.5-0.5b-instruct-q4_k_m.gguf";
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

function json(url) {
  return new Promise((resolve, reject) => {
    const headers = { "user-agent": "stockat-fetch-model", accept: "application/json" };
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
    if (token && /api\.github\.com/i.test(url)) headers.authorization = `Bearer ${token}`;
    https
      .get(url, { headers }, (res) => {
        let raw = "";
        res.on("data", (chunk) => {
          raw += chunk;
        });
        res.on("end", () => {
          try {
            resolve(JSON.parse(raw));
          } catch (error) {
            reject(error);
          }
        });
      })
      .on("error", reject);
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

function extractZip(zipPath, extractDir) {
  if (process.platform === "win32") {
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
  const releases = await json("https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=20");
  let asset = null;
  for (const release of releases) {
    asset = (release.assets || []).find((item) => /llama-.*-bin-win-cpu-x64\.zip$/i.test(item.name));
    if (asset) break;
  }
  if (!asset) throw new Error("Binaire llama.cpp Windows introuvable.");
  const zipPath = path.join(MODELS, "llama-cli.zip");
  const extractDir = path.join(MODELS, "_llama_extract");
  fs.rmSync(extractDir, { recursive: true, force: true });
  fs.mkdirSync(extractDir, { recursive: true });
  await download(asset.browser_download_url, zipPath);
  extractZip(zipPath, extractDir);
  fs.rmSync(zipPath, { force: true });
  const found = walkFor(extractDir, /^llama-cli\.exe$/i);
  if (!found) throw new Error("llama-cli.exe absent de l'archive.");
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

function cleanup() {
  for (const name of fs.readdirSync(MODELS)) {
    if (KEEP.has(name) || name.toLowerCase().endsWith(".dll")) continue;
    fs.rmSync(path.join(MODELS, name), { recursive: true, force: true });
  }
}

async function main() {
  fs.mkdirSync(MODELS, { recursive: true });
  const gguf = path.join(MODELS, GGUF_NAME);
  if (!fileReady(gguf, 100_000_000)) {
    console.log("Telechargement du modele (~400 Mo)...");
    await download(GGUF_URL, gguf);
  }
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
