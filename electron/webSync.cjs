const { app, ipcMain, safeStorage } = require("electron");
const fs = require("fs");
const path = require("path");
const { assertTrustedIpc } = require("./appProtocol.cjs");
const { atomicWrite } = require("./backupStorage.cjs");

const PROTOCOL_VERSION = "1";
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const MAX_PHOTO_UPLOAD_BYTES = 2 * 1024 * 1024;
const SAFE_SEGMENT = /^[A-Za-z0-9._:-]{1,200}$/;
const PHOTO_DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/i;

const DEFAULT_STORE = {
  enabled: false,
  baseUrl: "",
  apiKeyEncrypted: "",
  autoSyncMinutes: 5,
  pausedAfterRestore: false,
  lastSyncAt: null,
  lastSyncError: null,
};

function validateBaseUrl(rawUrl, { isPackaged = true } = {}) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    throw new Error("Indiquez l’adresse de l’API de votre site.");
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Adresse de l’API invalide.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("L’adresse ne doit pas contenir d’identifiant ni de mot de passe.");
  }
  if (parsed.search || parsed.hash) {
    throw new Error("L’adresse ne doit pas contenir de paramètres ni d’ancre.");
  }
  const isLocal = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  const protocolOk = parsed.protocol === "https:" || (!isPackaged && parsed.protocol === "http:" && isLocal);
  if (!protocolOk) {
    throw new Error("L’adresse doit utiliser HTTPS.");
  }
  const pathname = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${pathname}`;
}

function safePathSegment(value, label) {
  if (typeof value !== "string" || !SAFE_SEGMENT.test(value) || value === "." || value === "..") {
    throw new Error(`${label} invalide.`);
  }
  return encodeURIComponent(value);
}

function decodePhotoDataUrl(dataUrl) {
  if (typeof dataUrl !== "string") throw new Error("Photo invalide.");
  const match = PHOTO_DATA_URL.exec(dataUrl);
  if (!match) throw new Error("Format de photo non supporté.");
  const contentType = match[1].toLowerCase();
  const buffer = Buffer.from(match[2], "base64");
  if (!buffer.length || buffer.byteLength > MAX_PHOTO_UPLOAD_BYTES) {
    throw new Error("La photo dépasse la taille maximale autorisée (2 Mo).");
  }
  return { contentType, buffer };
}

function sanitizeAutoMinutes(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 5;
  if (num <= 0) return 0;
  return Math.max(1, Math.min(120, Math.round(num)));
}

function publicConfig(store) {
  return {
    enabled: Boolean(store.enabled),
    baseUrl: typeof store.baseUrl === "string" ? store.baseUrl : "",
    hasApiKey: Boolean(store.apiKeyEncrypted),
    autoSyncMinutes: sanitizeAutoMinutes(store.autoSyncMinutes),
    pausedAfterRestore: Boolean(store.pausedAfterRestore),
    lastSyncAt: typeof store.lastSyncAt === "string" ? store.lastSyncAt : null,
    lastSyncError: typeof store.lastSyncError === "string" ? store.lastSyncError : null,
  };
}

async function readBoundedText(response) {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
    throw new Error("Réponse du site trop volumineuse (max 5 Mo).");
  }
  if (!response.body || typeof response.body.getReader !== "function") {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > MAX_RESPONSE_BYTES) {
      throw new Error("Réponse du site trop volumineuse (max 5 Mo).");
    }
    return text;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      throw new Error("Réponse du site trop volumineuse (max 5 Mo).");
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString("utf8");
}

function createWebSyncController({
  storePath,
  encryption = safeStorage,
  fetchImpl = fetch,
  isPackaged = true,
}) {
  function readStore() {
    try {
      const parsed = JSON.parse(fs.readFileSync(storePath, "utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { ...DEFAULT_STORE };
      return { ...DEFAULT_STORE, ...parsed };
    } catch {
      return { ...DEFAULT_STORE };
    }
  }

  function writeStore(next) {
    fs.mkdirSync(path.dirname(storePath), { recursive: true });
    atomicWrite(storePath, JSON.stringify(next, null, 2));
  }

  function decryptKey(store) {
    if (!store.apiKeyEncrypted) return "";
    if (!encryption.isEncryptionAvailable()) {
      throw new Error("Le chiffrement système est indisponible pour lire la clé d’accès.");
    }
    return encryption.decryptString(Buffer.from(store.apiKeyEncrypted, "base64"));
  }

  function getConfig() {
    return publicConfig(readStore());
  }

  function saveConfig(input) {
    if (!input || typeof input !== "object") throw new Error("Configuration invalide.");
    const current = readStore();
    const enabled = Boolean(input.enabled);
    const hasUrl = typeof input.baseUrl === "string" && input.baseUrl.trim().length > 0;
    const baseUrl = enabled || hasUrl ? validateBaseUrl(input.baseUrl, { isPackaged }) : "";
    let apiKeyEncrypted = current.apiKeyEncrypted || "";

    if (typeof input.apiKey === "string" && input.apiKey.trim()) {
      if (!encryption.isEncryptionAvailable()) {
        throw new Error("Le chiffrement système est indisponible : impossible d’enregistrer la clé d’accès en sécurité.");
      }
      apiKeyEncrypted = encryption.encryptString(input.apiKey.trim()).toString("base64");
    }

    if (enabled && !apiKeyEncrypted) {
      throw new Error("Indiquez une clé d’accès API pour activer la synchronisation.");
    }

    const next = {
      ...current,
      enabled,
      baseUrl,
      apiKeyEncrypted,
      autoSyncMinutes: sanitizeAutoMinutes(input.autoSyncMinutes ?? current.autoSyncMinutes),
      lastSyncError: null,
    };
    writeStore(next);
    return publicConfig(next);
  }

  function clearConfig() {
    const next = { ...DEFAULT_STORE };
    writeStore(next);
    return publicConfig(next);
  }

  function setPausedAfterRestore(paused) {
    const current = readStore();
    // Only pause if web sync is configured; otherwise keep state untouched.
    if (paused && !current.enabled && !current.baseUrl) return publicConfig(current);
    const next = { ...current, pausedAfterRestore: Boolean(paused) };
    writeStore(next);
    return publicConfig(next);
  }

  function saveStatus(status) {
    const current = readStore();
    const next = {
      ...current,
      lastSyncAt: typeof status?.lastSyncAt === "string" ? status.lastSyncAt : current.lastSyncAt,
      lastSyncError: typeof status?.lastSyncError === "string" ? status.lastSyncError.slice(0, 1_000) : null,
    };
    writeStore(next);
    return publicConfig(next);
  }

  async function request(req) {
    if (!req || typeof req !== "object") throw new Error("Requête de synchronisation invalide.");
    const store = readStore();
    if (!store.baseUrl) throw new Error("Aucune adresse d’API configurée.");
    const apiKey = decryptKey(store);
    if (!apiKey) throw new Error("Aucune clé d’accès API configurée.");
    const baseUrl = validateBaseUrl(store.baseUrl, { isPackaged });

    let url = "";
    let method = "GET";
    const headers = {
      Authorization: `Bearer ${apiKey}`,
      "X-Stockat-Protocol": PROTOCOL_VERSION,
    };
    let body;

    if (req.action === "status") {
      url = `${baseUrl}/status`;
      method = "GET";
    } else if (req.action === "fetchOrders") {
      url = `${baseUrl}/orders?status=pending`;
      method = "GET";
    } else if (req.action === "pushCatalog") {
      url = `${baseUrl}/catalog`;
      method = "PUT";
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(req.catalog ?? {});
    } else if (req.action === "uploadPhoto") {
      const photoId = safePathSegment(req.photoId, "Identifiant photo");
      const productId = typeof req.productId === "string" ? req.productId.slice(0, 200) : "";
      const decoded = decodePhotoDataUrl(req.dataUrl);
      url = `${baseUrl}/photos/${photoId}`;
      method = "PUT";
      headers["Content-Type"] = decoded.contentType;
      if (productId) headers["X-Product-Id"] = productId;
      body = decoded.buffer;
    } else if (req.action === "ackOrder") {
      const externalOrderId = safePathSegment(req.externalOrderId, "Identifiant commande");
      url = `${baseUrl}/orders/${externalOrderId}/ack`;
      method = "POST";
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(req.body ?? {});
    } else {
      throw new Error("Action de synchronisation non autorisée.");
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetchImpl(url, {
        method,
        headers,
        body,
        redirect: "error",
        signal: controller.signal,
      });
      const text = await readBoundedText(response);
      let data = undefined;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = undefined;
        }
      }
      if (!response.ok) {
        const message =
          data && typeof data === "object" && typeof data.error === "string"
            ? data.error
            : `Réponse HTTP ${response.status}`;
        return { ok: false, status: response.status, error: message };
      }
      return { ok: true, status: response.status, data };
    } catch (error) {
      if (error && error.name === "AbortError") {
        return { ok: false, status: 0, error: "Délai d’attente dépassé (15 s)." };
      }
      return {
        ok: false,
        status: 0,
        error: error instanceof Error ? error.message : "Erreur réseau.",
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async function test() {
    const result = await request({ action: "status" });
    if (!result.ok) return { ok: false, error: result.error || "Connexion impossible." };
    const data = result.data && typeof result.data === "object" ? result.data : {};
    return {
      ok: Boolean(data.ok !== false),
      protocolVersion: typeof data.protocolVersion === "number" ? data.protocolVersion : undefined,
      siteName: typeof data.siteName === "string" ? data.siteName : undefined,
    };
  }

  return {
    getConfig,
    saveConfig,
    clearConfig,
    setPausedAfterRestore,
    saveStatus,
    request,
    test,
  };
}

function registerWebSyncIpc() {
  const controller = createWebSyncController({
    storePath: path.join(app.getPath("userData"), "web-sync.json"),
    encryption: safeStorage,
    isPackaged: app.isPackaged,
  });

  ipcMain.handle("webSync:getConfig", (event) => {
    assertTrustedIpc(event);
    return controller.getConfig();
  });
  ipcMain.handle("webSync:saveConfig", (event, input) => {
    assertTrustedIpc(event);
    return controller.saveConfig(input);
  });
  ipcMain.handle("webSync:clearConfig", (event) => {
    assertTrustedIpc(event);
    return controller.clearConfig();
  });
  ipcMain.handle("webSync:test", (event) => {
    assertTrustedIpc(event);
    return controller.test();
  });
  ipcMain.handle("webSync:request", (event, req) => {
    assertTrustedIpc(event);
    return controller.request(req);
  });
  ipcMain.handle("webSync:setPausedAfterRestore", (event, paused) => {
    assertTrustedIpc(event);
    return controller.setPausedAfterRestore(paused);
  });
  ipcMain.handle("webSync:saveStatus", (event, status) => {
    assertTrustedIpc(event);
    return controller.saveStatus(status);
  });

  return controller;
}

module.exports = {
  createWebSyncController,
  decodePhotoDataUrl,
  registerWebSyncIpc,
  safePathSegment,
  validateBaseUrl,
};
