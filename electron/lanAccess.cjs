const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const net = require("net");
const os = require("os");
const path = require("path");
const util = require("util");
const zlib = require("zlib");
const { atomicWrite } = require("./backupStorage.cjs");

const gzipAsync = util.promisify(zlib.gzip);

const ALLOWED_RPC_METHODS = new Set([
  "saveSettings",
  "renameCategory",
  "removeCategory",
  "saveProductFormLan",
  "setProductArchived",
  "syncProductStatus",
  "importArticles",
  "saveMovement",
  "voidMovement",
  "saveLotPurchase",
  "saveSale",
  "voidSale",
  "saveReservation",
  "cancelReservation",
  "expireReservations",
  "saveDeposit",
  "recordPayout",
  "cancelPayout",
  "returnToDepositor",
  "addRestorationCost",
  "voidRestorationCost",
  "startInventorySession",
  "recordInventoryCount",
  "completeInventorySession",
  "completeInventoryWithCounts",
  "cancelInventorySession",
  "upsertParty",
  "saveParty",
  "deleteParty",
  "markWishNotified",
  "setProductsWebPublished",
  "publishAllSellableProducts",
  "webSyncNow",
  "webSyncRetryConflict",
  "webSyncDismissConflict",
  "webSyncResumeAfterRestore",
]);

const DEFAULT_LAN_PORT = 47322;
const COOKIE_NAME = "stockat_lan_session";
const SESSION_DAYS = 30;
const SESSION_MAX_AGE_SECONDS = SESSION_DAYS * 86_400;
const SLIDING_REFRESH_MS = 86_400_000;
const MAX_DEVICES = 10;
const PAIRING_TTL_MS = 5 * 60_000;
const PAIRING_LOCK_MS = 5 * 60_000;
const MAX_PAIR_FAILURES = 5;
const MAX_RPC_BYTES = 20 * 1024 * 1024;
const MAX_PAIR_BYTES = 4 * 1024;
const MAX_RPC_PER_MINUTE = 120;
const MAX_SSE_PER_SESSION = 10;
const HEARTBEAT_MS = 25_000;
const PHOTO_ID_PATTERN = /^[A-Za-z0-9:_-]{1,200}$/;
const PUBLIC_STATIC_PATHS = new Set(["/manifest.json", "/favicon.svg", "/favicon.ico", "/logo.png"]);

const LAN_CSP = [
  "default-src 'self'",
  "base-uri 'none'",
  "connect-src 'self'",
  "font-src 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "img-src 'self' data: blob:",
  "media-src 'none'",
  "object-src 'none'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
].join("; ");

const MIME_BY_EXT = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

function sha256(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

function sameSecret(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function normalizeRemoteIp(rawIp) {
  const text = String(rawIp || "").trim();
  if (text.startsWith("::ffff:")) return text.slice(7);
  return text;
}

/**
 * Allows loopback, RFC 1918 private LAN ranges, Tailscale CGNAT (100.64.0.0/10),
 * and IPv6 loopback / ULA / link-local. Rejects all public Internet IPs.
 */
function isAllowedLanIp(rawIp) {
  const ip = normalizeRemoteIp(rawIp);
  if (!ip) return false;
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    const [a, b] = parts;
    if (a === 127) return true;
    if (a === 10) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === "::1") return true;
    if (lower.startsWith("fc") || lower.startsWith("fd")) return true;
    if (lower.startsWith("fe80:")) return true;
    return false;
  }
  return false;
}

function rankAddress(address) {
  if (address.startsWith("192.168.")) return 0;
  if (address.startsWith("10.")) return 1;
  const match = /^172\.(\d+)\./.exec(address);
  if (match && Number(match[1]) >= 16 && Number(match[1]) <= 31) return 2;
  const cg = /^100\.(\d+)\./.exec(address);
  if (cg && Number(cg[1]) >= 64 && Number(cg[1]) <= 127) return 3;
  return 4;
}

function lanAddresses() {
  const found = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      const family = entry.family;
      if (family !== "IPv4" && family !== 4) continue;
      if (entry.internal) continue;
      if (entry.address.startsWith("169.254.")) continue;
      if (!isAllowedLanIp(entry.address)) continue;
      found.push(entry.address);
    }
  }
  return [...new Set(found)].sort((a, b) => rankAddress(a) - rankAddress(b) || a.localeCompare(b));
}

/** Validates Host header strictly against loopback or allowed LAN IPs + bound port (blocks DNS rebinding). */
function isAllowedHost(hostHeader, boundPort, allowedIps = []) {
  if (typeof hostHeader !== "string" || !hostHeader.trim()) return false;
  const value = hostHeader.trim().toLowerCase();
  const match = /^(\[[^\]]+\]|[^:\s]+):(\d+)$/.exec(value);
  if (!match) return false;
  const hostname = match[1].replace(/^\[|\]$/g, "");
  const port = Number(match[2]);
  if (port !== boundPort) return false;
  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1") return true;
  if (allowedIps.includes(hostname)) return true;
  return isAllowedLanIp(hostname);
}

function safeDecodeURIComponent(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function parseCookies(header) {
  const out = {};
  if (typeof header !== "string") return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    const decoded = safeDecodeURIComponent(val);
    if (decoded !== null) out[key] = decoded;
  }
  return out;
}

function buildSessionCookie(token, maxAge = SESSION_MAX_AGE_SECONDS) {
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}

function clearSessionCookie() {
  return `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        const error = new Error("Données trop volumineuses.");
        error.status = 413;
        req.pause();
        fail(error);
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on("aborted", () => fail(new Error("Envoi interrompu.")));
    req.on("error", fail);
  });
}

function sendResponse(res, status, body, contentType, extraHeaders = {}) {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(body);
  res.writeHead(status, {
    "Content-Type": contentType,
    "Content-Length": payload.length,
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": LAN_CSP,
    ...extraHeaders,
  });
  res.end(payload);
}

function sendJson(res, status, data, extraHeaders = {}) {
  sendResponse(res, status, JSON.stringify(data), "application/json; charset=utf-8", extraHeaders);
}

function createLanSessionStore(storePath, nowFn = () => Date.now()) {
  function read() {
    try {
      const raw = JSON.parse(fs.readFileSync(storePath, "utf8"));
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return { enabled: false, autoStart: false, preventSleep: false, port: DEFAULT_LAN_PORT, devices: [] };
      }
      return {
        enabled: Boolean(raw.enabled),
        autoStart: Boolean(raw.autoStart),
        preventSleep: Boolean(raw.preventSleep),
        port: Number.isSafeInteger(raw.port) && raw.port > 0 ? raw.port : DEFAULT_LAN_PORT,
        devices: Array.isArray(raw.devices) ? raw.devices : [],
      };
    } catch {
      return { enabled: false, autoStart: false, preventSleep: false, port: DEFAULT_LAN_PORT, devices: [] };
    }
  }

  function write(data) {
    fs.mkdirSync(path.dirname(storePath), { recursive: true });
    atomicWrite(storePath, JSON.stringify(data, null, 2));
  }

  function pruneExpired(state) {
    const now = nowFn();
    state.devices = state.devices.filter((d) => d && typeof d.tokenHash === "string" && new Date(d.expiresAt).getTime() > now);
    return state;
  }

  function createSession(deviceName) {
    const state = pruneExpired(read());
    const cleanName = String(deviceName || "Appareil mobile").trim().slice(0, 60) || "Appareil mobile";
    const token = crypto.randomBytes(32).toString("base64url");
    const tokenHash = sha256(token);
    const id = crypto.randomUUID();
    const now = new Date(nowFn());
    const expires = new Date(now.getTime() + SESSION_MAX_AGE_SECONDS * 1000);
    const device = {
      id,
      name: cleanName,
      tokenHash,
      createdAt: now.toISOString(),
      lastSeenAt: now.toISOString(),
      expiresAt: expires.toISOString(),
    };
    const evictedIds = [];
    while (state.devices.length >= MAX_DEVICES) {
      const removed = state.devices.shift();
      if (removed?.id) evictedIds.push(removed.id);
    }
    state.devices.push(device);
    write(state);
    return { token, device: publicDevice(device), evictedIds };
  }

  function verifyToken(token) {
    if (typeof token !== "string" || !token) return null;
    const state = pruneExpired(read());
    const candidate = sha256(token);
    const match = state.devices.find((d) => sameSecret(d.tokenHash, candidate));
    if (!match) return null;
    const now = nowFn();
    const lastSeen = new Date(match.lastSeenAt).getTime();
    let shouldRefreshCookie = false;
    if (Number.isNaN(lastSeen) || now - lastSeen >= SLIDING_REFRESH_MS) {
      match.lastSeenAt = new Date(now).toISOString();
      match.expiresAt = new Date(now + SESSION_MAX_AGE_SECONDS * 1000).toISOString();
      write(state);
      shouldRefreshCookie = true;
    }
    return { device: publicDevice(match), shouldRefreshCookie };
  }

  function revokeDevice(id) {
    const state = read();
    const before = state.devices.length;
    state.devices = state.devices.filter((d) => d.id !== id);
    if (state.devices.length !== before) write(state);
    return state.devices.length !== before;
  }

  function revokeAll() {
    const state = read();
    state.devices = [];
    write(state);
  }

  function setAutoStart(autoStart) {
    const state = read();
    state.autoStart = Boolean(autoStart);
    write(state);
    return publicState(state);
  }

  function setPreventSleep(preventSleep) {
    const state = read();
    state.preventSleep = Boolean(preventSleep);
    write(state);
    return publicState(state);
  }

  function setEnabled(enabled) {
    const state = read();
    state.enabled = Boolean(enabled);
    write(state);
    return publicState(state);
  }

  function publicDevice(device) {
    return {
      id: device.id,
      name: device.name,
      createdAt: device.createdAt,
      lastSeenAt: device.lastSeenAt,
      expiresAt: device.expiresAt,
    };
  }

  function publicState(state = pruneExpired(read())) {
    return {
      enabled: Boolean(state.enabled),
      autoStart: Boolean(state.autoStart),
      preventSleep: Boolean(state.preventSleep),
      port: state.port,
      devices: state.devices.map(publicDevice),
    };
  }

  return {
    read,
    publicState,
    createSession,
    verifyToken,
    revokeDevice,
    revokeAll,
    setAutoStart,
    setPreventSleep,
    setEnabled,
  };
}

function isInside(root, file) {
  const rel = path.relative(root, file);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function resolveStaticFile(root, urlPath) {
  let clean = "/";
  try {
    clean = decodeURIComponent((urlPath || "/").split("?")[0]);
  } catch {
    clean = "/";
  }
  const relative = clean.replace(/\\/g, "/").replace(/^\/+/, "");
  if (relative.split("/").includes("..")) return null;
  const candidates = relative
    ? [path.join(root, relative), path.join(root, `${relative}.html`), path.join(root, relative, "index.html")]
    : [path.join(root, "index.html")];
  for (const file of candidates) {
    const resolved = path.resolve(file);
    if (isInside(root, resolved) && fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      return resolved;
    }
  }
  const isAsset = relative.startsWith("_next/") || path.extname(relative) !== "";
  if (isAsset) return null;
  const fallback = path.join(root, "index.html");
  return fs.existsSync(fallback) ? fallback : null;
}

function injectLanMeta(html) {
  const tag = '<meta name="stockat-lan" content="1" />';
  if (html.includes('name="stockat-lan"')) return html;
  if (html.includes("</head>")) return html.replace("</head>", `${tag}</head>`);
  return `${tag}${html}`;
}

function createLanAccessServer(options) {
  const store = options.store;
  const pairHtml = options.pairHtml || "";
  const staticRoot = options.staticRoot || "";
  const devUrl = options.devUrl || "";
  const getAddresses = options.addresses || lanAddresses;
  const preferredPort = options.port ?? DEFAULT_LAN_PORT;
  const nowFn = options.now || (() => Date.now());
  const onRunningChange = options.onRunningChange || (() => undefined);

  let server = null;
  let boundPort = 0;
  let portFallback = false;
  let pairing = null;
  let pairFailures = 0;
  let pairLockedUntil = 0;
  const sseByDevice = new Map();
  const rpcHits = new Map();
  let heartbeatTimer = null;

  function activeAddresses() {
    return getAddresses().filter((addr) => isAllowedLanIp(addr));
  }

  function isCsrfValid(req) {
    if (req.headers["x-stockat-lan"] !== "1") return false;
    const secFetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();
    if (secFetchSite === "cross-site") return false;
    const origin = req.headers.origin;
    if (origin) {
      const expected = `http://${req.headers.host || ""}`.toLowerCase();
      if (String(origin).toLowerCase() !== expected) return false;
    }
    return true;
  }

  function isRpcRateLimited(deviceId) {
    const now = nowFn();
    const recent = (rpcHits.get(deviceId) || []).filter((ts) => now - ts < 60_000);
    if (recent.length >= MAX_RPC_PER_MINUTE) {
      rpcHits.set(deviceId, recent);
      return true;
    }
    recent.push(now);
    rpcHits.set(deviceId, recent);
    return false;
  }

  function closeDeviceSse(deviceId) {
    const set = sseByDevice.get(deviceId);
    if (!set) return;
    for (const res of set) {
      try {
        res.end();
      } catch {
        // Ignore already closed stream.
      }
    }
    sseByDevice.delete(deviceId);
  }

  function closeAllSse() {
    for (const deviceId of [...sseByDevice.keys()]) closeDeviceSse(deviceId);
  }

  function notifyChange() {
    for (const set of sseByDevice.values()) {
      for (const res of set) {
        try {
          res.write("event: change\ndata: {}\n\n");
        } catch {
          // Will be cleaned up on close.
        }
      }
    }
  }

  function createPairing() {
    const now = nowFn();
    if (now < pairLockedUntil) {
      const waitSec = Math.max(1, Math.ceil((pairLockedUntil - now) / 1000));
      throw new Error(`Appairage temporairement verrouillé (${waitSec} s).`);
    }
    const pin = String(crypto.randomInt(100_000, 1_000_000));
    const token = crypto.randomBytes(16).toString("base64url");
    const expiresAt = new Date(now + PAIRING_TTL_MS).toISOString();
    pairing = { pin, token, expiresAtMs: now + PAIRING_TTL_MS };
    const addresses = activeAddresses();
    return {
      pin,
      token,
      expiresAt,
      port: boundPort,
      addresses,
      urls: addresses.map((addr) => `http://${addr}:${boundPort}/pair?t=${token}`),
    };
  }

  function recordPairFailure() {
    pairFailures += 1;
    if (pairFailures >= MAX_PAIR_FAILURES) {
      pairFailures = 0;
      pairLockedUntil = nowFn() + PAIRING_LOCK_MS;
      pairing = null;
    }
  }

  async function handlePairPost(req, res) {
    const now = nowFn();
    if (now < pairLockedUntil) {
      sendJson(res, 429, { ok: false, error: "Trop d’essais. Réessayez dans quelques minutes." });
      return;
    }
    const secFetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();
    if (secFetchSite === "cross-site") {
      sendJson(res, 403, { ok: false, error: "Origine refusée." });
      return;
    }
    if (req.headers.origin) {
      const expected = `http://${req.headers.host || ""}`.toLowerCase();
      if (String(req.headers.origin).toLowerCase() !== expected) {
        sendJson(res, 403, { ok: false, error: "Origine refusée." });
        return;
      }
    }
    let body;
    try {
      const raw = await readBody(req, MAX_PAIR_BYTES);
      body = JSON.parse(raw.toString("utf8"));
    } catch (error) {
      sendJson(res, error?.status || 400, { ok: false, error: "Requête d’appairage invalide." });
      return;
    }
    if (!pairing || now > pairing.expiresAtMs) {
      pairing = null;
      // Do not increment pairFailures when no active code exists, avoiding unauthenticated lockout DoS.
      sendJson(res, 401, { ok: false, error: "Code expiré. Générez un nouveau code sur l’ordinateur." });
      return;
    }
    const pinOk = typeof body?.pin === "string" && sameSecret(body.pin.trim(), pairing.pin);
    const tokenOk = typeof body?.token === "string" && sameSecret(body.token.trim(), pairing.token);
    if (!pinOk && !tokenOk) {
      recordPairFailure();
      sendJson(res, 401, { ok: false, error: "Code invalide." });
      return;
    }
    // Single-use pairing credential: destroy immediately after success.
    pairing = null;
    pairFailures = 0;
    const { token, device, evictedIds = [] } = store.createSession(body?.deviceName);
    for (const evictedId of evictedIds) {
      closeDeviceSse(evictedId);
      rpcHits.delete(evictedId);
    }
    sendJson(res, 200, { ok: true, device }, { "Set-Cookie": buildSessionCookie(token) });
  }

  function servePublicStatic(urlPath, res) {
    if (!staticRoot) return false;
    const rel = urlPath.replace(/^\/+/, "");
    const candidate = path.resolve(path.join(staticRoot, rel));
    if (!isInside(staticRoot, candidate) || !fs.existsSync(candidate)) return false;
    const ext = path.extname(candidate).toLowerCase();
    sendResponse(res, 200, fs.readFileSync(candidate), MIME_BY_EXT[ext] || "application/octet-stream");
    return true;
  }

  async function proxyDev(req, res, pathnameAndSearch) {
    const upstream = await fetch(new URL(pathnameAndSearch, devUrl), {
      method: req.method,
      headers: { Accept: req.headers.accept || "*/*" },
    });
    const contentType = upstream.headers.get("content-type") || "application/octet-stream";
    if (contentType.includes("text/html")) {
      const html = injectLanMeta(await upstream.text());
      sendResponse(res, upstream.status, html, contentType);
      return;
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    sendResponse(res, upstream.status, buf, contentType);
  }

  async function handler(req, res) {
    try {
      if (!isAllowedLanIp(req.socket?.remoteAddress)) {
        sendJson(res, 403, { error: "Accès réservé au réseau local." });
        return;
      }
      const allowedIps = activeAddresses();
      if (!isAllowedHost(req.headers.host, boundPort, allowedIps)) {
        sendJson(res, 403, { error: "Hôte non autorisé." });
        return;
      }
      const url = new URL(req.url || "/", `http://${req.headers.host}`);

      if (req.method === "GET" && url.pathname === "/pair") {
        sendResponse(res, 200, pairHtml, "text/html; charset=utf-8");
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/lan/pair") {
        await handlePairPost(req, res);
        return;
      }
      if (req.method === "GET" && PUBLIC_STATIC_PATHS.has(url.pathname)) {
        if (servePublicStatic(url.pathname, res)) return;
        if (devUrl) {
          await proxyDev(req, res, url.pathname + url.search);
          return;
        }
        sendJson(res, 404, { error: "Introuvable." });
        return;
      }

      const cookies = parseCookies(req.headers.cookie);
      const sessionToken = cookies[COOKIE_NAME] || "";
      const verified = store.verifyToken(sessionToken);
      if (!verified) {
        const accept = String(req.headers.accept || "");
        if (req.method === "GET" && !url.pathname.startsWith("/api/") && !url.pathname.startsWith("/_next/") && accept.includes("text/html")) {
          res.writeHead(302, { Location: "/pair", "Cache-Control": "no-store" });
          res.end();
          return;
        }
        sendJson(res, 401, { error: "Appareil non autorisé." });
        return;
      }

      const extraHeaders = verified.shouldRefreshCookie
        ? { "Set-Cookie": buildSessionCookie(sessionToken) }
        : {};
      const deviceId = verified.device.id;

      if (req.method === "POST" && url.pathname === "/api/lan/logout") {
        if (!isCsrfValid(req)) {
          sendJson(res, 403, { error: "Requête refusée (CSRF)." });
          return;
        }
        store.revokeDevice(deviceId);
        closeDeviceSse(deviceId);
        sendJson(res, 200, { ok: true }, { "Set-Cookie": clearSessionCookie() });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/lan/events") {
        const existingSet = sseByDevice.get(deviceId) || new Set();
        if (existingSet.size >= MAX_SSE_PER_SESSION) {
          sendJson(res, 429, { error: "Trop de connexions actives pour cet appareil." });
          return;
        }
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-store",
          Connection: "keep-alive",
          "X-Content-Type-Options": "nosniff",
          ...extraHeaders,
        });
        res.write(": connected\n\n");
        existingSet.add(res);
        sseByDevice.set(deviceId, existingSet);
        req.on("close", () => {
          const set = sseByDevice.get(deviceId);
          if (!set) return;
          set.delete(res);
          if (!set.size) sseByDevice.delete(deviceId);
        });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/lan/state") {
        const data = await options.onState();
        const json = Buffer.from(JSON.stringify(data), "utf8");
        if (String(req.headers["accept-encoding"] || "").includes("gzip") && json.length > 1024) {
          const zipped = await gzipAsync(json);
          sendResponse(res, 200, zipped, "application/json; charset=utf-8", {
            "Content-Encoding": "gzip",
            ...extraHeaders,
          });
          return;
        }
        sendResponse(res, 200, json, "application/json; charset=utf-8", extraHeaders);
        return;
      }

      const photoMatch = /^\/api\/lan\/photos\/([^/]+)$/.exec(url.pathname);
      if (req.method === "GET" && photoMatch) {
        const photoId = safeDecodeURIComponent(photoMatch[1]);
        if (!photoId || !PHOTO_ID_PATTERN.test(photoId)) {
          sendJson(res, 404, { error: "Photo introuvable." });
          return;
        }
        const dataUrl = await options.onPhoto(photoId);
        if (typeof dataUrl !== "string" || !dataUrl) {
          sendJson(res, 404, { error: "Photo introuvable." });
          return;
        }
        const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
        if (!match) {
          sendJson(res, 404, { error: "Photo introuvable." });
          return;
        }
        sendResponse(res, 200, Buffer.from(match[2], "base64"), match[1].toLowerCase(), {
          "Cache-Control": "private, max-age=86400",
          ...extraHeaders,
        });
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/lan/backup") {
        const backup = await options.onBackup();
        const json = JSON.stringify(backup, null, 2);
        const stamp = new Date().toISOString().slice(0, 10);
        sendResponse(res, 200, json, "application/json; charset=utf-8", {
          "Content-Disposition": `attachment; filename="stockat-sauvegarde-${stamp}.json"`,
          ...extraHeaders,
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/lan/rpc") {
        if (!isCsrfValid(req)) {
          sendJson(res, 403, { error: "Requête refusée (CSRF)." });
          return;
        }
        if (isRpcRateLimited(deviceId)) {
          sendJson(res, 429, { error: "Trop de requêtes. Patientez un instant." });
          return;
        }
        let body;
        try {
          const raw = await readBody(req, MAX_RPC_BYTES);
          body = JSON.parse(raw.toString("utf8"));
        } catch (error) {
          sendJson(res, error?.status || 400, { error: error?.message || "Corps JSON invalide." });
          return;
        }
        if (!body || typeof body.method !== "string") {
          sendJson(res, 400, { error: "Méthode RPC manquante." });
          return;
        }
        if (!ALLOWED_RPC_METHODS.has(body.method)) {
          sendJson(res, 403, { error: "Méthode RPC non autorisée." });
          return;
        }
        const rpcRes = await options.onRpc(body.method, body.args);
        if (!rpcRes || rpcRes.ok === false) {
          sendJson(res, Number(rpcRes?.status) || 400, { ok: false, error: rpcRes?.error || "Erreur." }, extraHeaders);
          return;
        }
        sendJson(res, 200, { ok: true, result: rpcRes.result }, extraHeaders);
        return;
      }

      if (req.method === "GET") {
        if (staticRoot) {
          const file = resolveStaticFile(staticRoot, url.pathname);
          if (!file) {
            sendJson(res, 404, { error: "Introuvable." });
            return;
          }
          const ext = path.extname(file).toLowerCase();
          if (ext === ".html") {
            const html = injectLanMeta(fs.readFileSync(file, "utf8"));
            sendResponse(res, 200, html, MIME_BY_EXT[".html"], extraHeaders);
            return;
          }
          sendResponse(res, 200, fs.readFileSync(file), MIME_BY_EXT[ext] || "application/octet-stream", extraHeaders);
          return;
        }
        if (devUrl) {
          await proxyDev(req, res, url.pathname + url.search);
          return;
        }
      }

      sendJson(res, 404, { error: "Introuvable." });
    } catch (error) {
      if (!res.headersSent && !res.writableEnded) {
        sendJson(res, Number(error?.status) || 500, {
          error: error instanceof Error ? error.message : "Erreur interne.",
        });
      }
    }
  }

  function info() {
    const persisted = store.publicState();
    const addresses = activeAddresses();
    return {
      ...persisted,
      running: Boolean(server),
      port: server ? boundPort : persisted.port,
      portFallback: Boolean(server) && portFallback,
      addresses,
      urls: server ? addresses.map((addr) => `http://${addr}:${boundPort}`) : [],
      activeConnections: [...sseByDevice.values()].reduce((sum, set) => sum + set.size, 0),
    };
  }

  function listenOn(portToTry) {
    return new Promise((resolve, reject) => {
      const candidate = http.createServer(handler);
      candidate.once("error", reject);
      candidate.listen(portToTry, "0.0.0.0", () => {
        candidate.removeListener("error", reject);
        resolve(candidate);
      });
    });
  }

  async function start() {
    if (server) return info();
    portFallback = false;
    try {
      server = await listenOn(preferredPort);
    } catch {
      server = await listenOn(0);
      portFallback = preferredPort > 0;
    }
    const addr = server.address();
    boundPort = typeof addr === "object" && addr ? addr.port : preferredPort;
    if (preferredPort > 0 && boundPort !== preferredPort) portFallback = true;
    heartbeatTimer = setInterval(() => {
      for (const set of sseByDevice.values()) {
        for (const res of set) {
          try {
            res.write(": ping\n\n");
          } catch {
            // Ignore closed stream.
          }
        }
      }
    }, HEARTBEAT_MS);
    if (typeof heartbeatTimer.unref === "function") heartbeatTimer.unref();
    store.setEnabled(true);
    onRunningChange(true);
    return info();
  }

  async function stop({ persistDisabled = false } = {}) {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    closeAllSse();
    pairing = null;
    if (persistDisabled) store.setEnabled(false);
    const active = server;
    server = null;
    boundPort = 0;
    portFallback = false;
    onRunningChange(false);
    if (!active) return info();
    active.closeIdleConnections?.();
    active.closeAllConnections?.();
    await new Promise((resolve) => active.close(() => resolve()));
    return info();
  }

  function revokeDevice(id) {
    store.revokeDevice(id);
    closeDeviceSse(id);
    rpcHits.delete(id);
    return info();
  }

  function revokeAll() {
    store.revokeAll();
    closeAllSse();
    rpcHits.clear();
    return info();
  }

  return {
    info,
    start,
    stop,
    createPairing,
    revokeDevice,
    revokeAll,
    notifyChange,
    setAutoStart: (autoStart) => {
      store.setAutoStart(autoStart);
      return info();
    },
    setPreventSleep: (preventSleep) => {
      store.setPreventSleep(preventSleep);
      return info();
    },
  };
}

module.exports = {
  ALLOWED_RPC_METHODS,
  COOKIE_NAME,
  DEFAULT_LAN_PORT,
  createLanAccessServer,
  createLanSessionStore,
  isAllowedHost,
  isAllowedLanIp,
};
