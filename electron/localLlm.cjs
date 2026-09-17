const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { app } = require("electron");

const PROMPT_LIMIT = 6_000;
const OUTPUT_LIMIT = 4_000;
const TIMEOUT_MS = 30_000;

const SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    intent: {
      type: "string",
      enum: [
        "sale",
        "purchase",
        "stock",
        "alerts",
        "ca",
        "create_product",
        "create_party",
        "update_price",
        "update_status",
        "adjust",
        "return",
        "loss",
        "help",
        "chat",
        "confirm",
        "cancel",
      ],
    },
    product: { type: "string" },
    quantity: { type: ["number", "null"] },
    unitPrice: { type: ["number", "null"] },
    purchasePrice: { type: ["number", "null"] },
    salePrice: { type: ["number", "null"] },
    counted: { type: ["number", "null"] },
    party: { type: "string" },
    phone: { type: "string" },
    partyKind: { type: "string", enum: ["client", "fournisseur", ""] },
    status: { type: "string", enum: ["en_stock", "reserve", "restauration", "vendu", ""] },
    name: { type: "string" },
    reply: { type: "string" },
  },
  required: [
    "intent",
    "product",
    "quantity",
    "unitPrice",
    "purchasePrice",
    "salePrice",
    "counted",
    "party",
    "phone",
    "partyKind",
    "status",
    "name",
    "reply",
  ],
  additionalProperties: false,
});

function llmDir() {
  if (app.isPackaged) return path.join(process.resourcesPath, "llm");
  return path.join(app.getAppPath(), "models");
}

function firstFile(dir, test) {
  if (!fs.existsSync(dir)) return null;
  const names = fs.readdirSync(dir);
  const hit = names.find((name) => test(name));
  return hit ? path.join(dir, hit) : null;
}

function modelPath() {
  return firstFile(llmDir(), (name) => name.toLowerCase().endsWith(".gguf"));
}

function cliPath() {
  return firstFile(llmDir(), (name) => /^llama-cli(\.exe)?$/i.test(name));
}

function ready() {
  return Boolean(modelPath() && cliPath());
}

function extractJson(raw) {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return raw.trim();
  return raw.slice(start, end + 1);
}

function runCli(prompt) {
  const model = modelPath();
  const cli = cliPath();
  const dir = llmDir();
  if (!model || !cli) {
    throw new Error("Modele local introuvable.");
  }
  const promptFile = path.join(os.tmpdir(), `stockat-llm-${process.pid}.txt`);
  const schemaFile = path.join(os.tmpdir(), `stockat-llm-${process.pid}.schema.json`);
  fs.writeFileSync(promptFile, prompt.trim().slice(0, PROMPT_LIMIT), "utf8");
  fs.writeFileSync(schemaFile, SCHEMA, "utf8");
  return new Promise((resolve, reject) => {
    const child = spawn(
      cli,
      [
        "-m",
        model,
        "-n",
        "180",
        "--temp",
        "0",
        "--top-k",
        "1",
        "--no-jinja",
        "--single-turn",
        "--simple-io",
        "--no-display-prompt",
        "--log-disable",
        "--json-schema-file",
        schemaFile,
        "-f",
        promptFile,
      ],
      { windowsHide: true, cwd: dir },
    );
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("Le modele local a mis trop de temps. Rien n'est ecrit."));
    }, TIMEOUT_MS);
    child.stdout.on("data", (chunk) => {
      out += chunk.toString("utf8");
      if (out.length > 80_000) child.kill();
    });
    child.stderr.on("data", (chunk) => {
      err += chunk.toString("utf8");
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      fs.rmSync(promptFile, { force: true });
      fs.rmSync(schemaFile, { force: true });
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      fs.rmSync(promptFile, { force: true });
      fs.rmSync(schemaFile, { force: true });
      const text = extractJson(out).slice(0, OUTPUT_LIMIT);
      if (text.startsWith("{")) {
        resolve(text);
        return;
      }
      reject(new Error(err.trim().slice(0, 180) || `Modele local: code ${code}.`));
    });
  });
}

module.exports = { ready, runCli };
