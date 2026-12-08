const http = require("http");
const crypto = require("crypto");
const os = require("os");

const MAX_PHOTO_BYTES = 12 * 1024 * 1024;
const ID_PATTERN = /^[A-Za-z0-9:_-]{1,80}$/;

function lanAddresses() {
  const found = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      const family = entry.family;
      if (family !== "IPv4" && family !== 4) continue;
      if (entry.internal) continue;
      if (entry.address.startsWith("169.254.")) continue;
      found.push(entry.address);
    }
  }
  return found;
}

function rankAddress(address) {
  if (address.startsWith("192.168.")) return 0;
  if (address.startsWith("10.")) return 1;
  const match = /^172\.(\d+)\./.exec(address);
  if (match && Number(match[1]) >= 16 && Number(match[1]) <= 31) return 2;
  return 3;
}

function isHeic(buffer) {
  if (buffer.length < 12 || buffer.subarray(4, 8).toString("ascii") !== "ftyp") return false;
  const brand = buffer.subarray(8, 12).toString("ascii");
  return brand === "heic" || brand === "heix" || brand === "hevc" || brand === "hevx" || brand === "mif1" || brand === "msf1";
}

function imageType(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return "image/png";
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return "";
}

function sameSecret(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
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
        const error = new Error("La photo dépasse 12 Mo.");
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
    req.on("close", () => {
      if (!settled) fail(new Error("Connexion fermée."));
    });
    req.on("error", fail);
  });
}

function send(res, status, body, type) {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(body);
  res.writeHead(status, {
    "Content-Type": type,
    "Content-Length": payload.length,
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy":
      "default-src 'none'; connect-src 'self'; img-src 'self' blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
  res.end(payload);
}

function createPhotoLan(options) {
  const getAddresses = options.addresses || lanAddresses;
  const maxBytes = options.maxBytes || MAX_PHOTO_BYTES;
  const maxUploads = options.maxUploads || 30;
  let server = null;
  let code = "";
  let port = 0;
  let uploads = [];
  let authFailures = [];

  function snapshot() {
    const addresses = [...new Set(getAddresses())]
      .filter((address) => /^\d{1,3}(?:\.\d{1,3}){3}$/.test(address) && !address.startsWith("169.254."))
      .sort((a, b) => rankAddress(a) - rankAddress(b) || a.localeCompare(b));
    return {
      port,
      code,
      addresses,
      urls: addresses.map((address) => `http://${address}:${port}/?c=${code}`),
    };
  }

  function isAuthLocked() {
    const now = Date.now();
    authFailures = authFailures.filter((stamp) => now - stamp < 60_000);
    return authFailures.length >= 10;
  }

  function authorized(req) {
    if (!code) return false;
    return sameSecret(req.headers["x-stockat-code"] || "", code);
  }

  function isUploadLimited() {
    const now = Date.now();
    uploads = uploads.filter((stamp) => now - stamp < 60_000);
    return uploads.length >= maxUploads;
  }

  function recordUpload() {
    const now = Date.now();
    uploads = uploads.filter((stamp) => now - stamp < 60_000);
    if (uploads.length >= maxUploads) return false;
    uploads.push(now);
    return true;
  }

  async function handler(req, res) {
    try {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      if (req.method === "GET" && url.pathname === "/") {
        send(res, 200, options.html || "", "text/html; charset=utf-8");
        return;
      }
      if (req.method === "GET" && url.pathname === "/favicon.svg" && options.faviconSvg) {
        send(res, 200, options.faviconSvg, "image/svg+xml; charset=utf-8");
        return;
      }
      if (isAuthLocked()) {
        send(res, 429, JSON.stringify({ error: "Trop d'essais de code. Réessayez dans une minute." }), "application/json; charset=utf-8");
        return;
      }
      if (!authorized(req)) {
        authFailures.push(Date.now());
        send(res, 401, JSON.stringify({ error: "Code refusé." }), "application/json; charset=utf-8");
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/items") {
        const items = await options.getItems();
        const safe = (Array.isArray(items) ? items : [])
          .filter((item) => item && ID_PATTERN.test(String(item.id)))
          .map((item) => ({
            id: String(item.id),
            reference: String(item.reference || "").slice(0, 200),
            name: String(item.name || "").slice(0, 500),
            hasPhoto: Boolean(item.hasPhoto),
          }))
          .sort((a, b) => a.reference.localeCompare(b.reference, "fr"));
        send(res, 200, JSON.stringify({ items: safe }), "application/json; charset=utf-8");
        return;
      }
      const photoPath = /^\/api\/items\/([^/]+)\/photo$/.exec(url.pathname);
      if (!photoPath) {
        send(res, 404, JSON.stringify({ error: "Introuvable." }), "application/json; charset=utf-8");
        return;
      }
      const id = decodeURIComponent(photoPath[1]);
      if (!ID_PATTERN.test(id)) {
        send(res, 404, JSON.stringify({ error: "Article introuvable." }), "application/json; charset=utf-8");
        return;
      }
      if (req.method === "GET") {
        const photo = await options.getPhoto(id);
        if (typeof photo !== "string" || !photo) {
          send(res, 204, "", "text/plain; charset=utf-8");
          return;
        }
        const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(photo);
        if (!match) {
          send(res, 204, "", "text/plain; charset=utf-8");
          return;
        }
        send(res, 200, Buffer.from(match[2], "base64"), match[1]);
        return;
      }
      if (req.method === "POST") {
        // Reject rate-limited callers before buffering up to 12 MiB in memory.
        if (isUploadLimited()) {
          send(res, 429, JSON.stringify({ error: "Trop de photos envoyées. Réessayez dans une minute." }), "application/json; charset=utf-8");
          return;
        }
        const body = await readBody(req, maxBytes);
        if (!recordUpload()) {
          send(res, 429, JSON.stringify({ error: "Trop de photos envoyées. Réessayez dans une minute." }), "application/json; charset=utf-8");
          return;
        }
        const type = imageType(body);
        if (!type) {
          const error = isHeic(body)
            ? "Cette photo est au format HEIC. Stockat enregistre une photo JPEG, PNG ou WebP."
            : "La photo doit être une image JPEG, PNG ou WebP.";
          send(res, 415, JSON.stringify({ error }), "application/json; charset=utf-8");
          return;
        }
        const saved = await options.savePhoto(id, { buffer: body, type });
        const result = {
          ok: true,
          reference: String(saved?.reference || ""),
          name: String(saved?.name || ""),
        };
        if (options.onSaved) options.onSaved(result);
        send(res, 200, JSON.stringify(result), "application/json; charset=utf-8");
        return;
      }
      send(res, 405, JSON.stringify({ error: "Méthode refusée." }), "application/json; charset=utf-8");
    } catch (error) {
      if (!res.headersSent && !res.writableEnded) {
        const status = Number(error?.status) || 500;
        send(
          res,
          status,
          JSON.stringify({ error: error instanceof Error ? error.message : "Erreur." }),
          "application/json; charset=utf-8",
        );
        // Let the error response flush before tearing down the socket (avoids truncated 413 on phones).
        res.once("finish", () => req.destroy());
      } else {
        req.destroy();
      }
    }
  }

  function listen(preferred) {
    return new Promise((resolve, reject) => {
      const attempt = (portToUse, fallback) => {
        const onError = (error) => {
          server.off("listening", onListening);
          if (fallback && error && error.code === "EADDRINUSE") {
            attempt(0, false);
            return;
          }
          reject(error);
        };
        const onListening = () => {
          server.off("error", onError);
          resolve(server.address().port);
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(portToUse, "0.0.0.0");
      };
      attempt(preferred, preferred !== 0);
    });
  }

  return {
    start() {
      if (server) return Promise.resolve(snapshot());
      code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
      server = http.createServer((req, res) => {
        void handler(req, res);
      });
      return listen(options.port ?? 0)
        .then((assigned) => {
          port = assigned;
          return snapshot();
        })
        .catch((error) => {
          server = null;
          code = "";
          port = 0;
          throw error;
        });
    },
    stop() {
      const current = server;
      server = null;
      code = "";
      port = 0;
      uploads = [];
      authFailures = [];
      if (!current) return Promise.resolve();
      return new Promise((resolve) => {
        current.close(() => resolve());
        // Drop idle HTTP/1.1 keep-alive connections so the dialog closes immediately.
        if (typeof current.closeAllConnections === "function") current.closeAllConnections();
      });
    },
    info() {
      return server ? snapshot() : null;
    },
  };
}

module.exports = {
  createPhotoLan,
  lanAddresses,
  rankAddress,
};
