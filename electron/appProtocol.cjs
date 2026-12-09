const { app, net, protocol } = require("electron");
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");

const LOCAL_ORIGIN = "stockat://app";
const CSP = [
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

/** Must be called before app.whenReady() so stockat:// behaves like a secure origin. */
function registerPrivilegedScheme() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: "stockat",
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: false,
        stream: true,
      },
    },
  ]);
}

function rendererRoot() {
  return path.join(app.getAppPath(), "out");
}

function isInside(root, file) {
  const rel = path.relative(root, file);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/** Resolves a static Next.js export path inside out/ while blocking path traversal. */
function resolveStatic(root, urlPath) {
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
  const fallback = path.join(root, "404.html");
  if (fs.existsSync(fallback)) return fallback;
  return path.join(root, "index.html");
}

/** Serves the static Next.js build from out/ with strict security headers. */
function registerAppProtocol() {
  const root = rendererRoot();
  protocol.handle("stockat", async (request) => {
    try {
      const url = new URL(request.url);
      const file = resolveStatic(root, url.pathname);
      if (!file) {
        return new Response("Introuvable", {
          status: 404,
          headers: { "content-type": "text/plain; charset=utf-8" },
        });
      }
      const response = await net.fetch(pathToFileURL(file).toString());
      const headers = new Headers(response.headers);
      headers.set("Content-Security-Policy", CSP);
      headers.set("Cross-Origin-Opener-Policy", "same-origin");
      headers.set("Cross-Origin-Embedder-Policy", "require-corp");
      headers.set("X-Content-Type-Options", "nosniff");
      headers.set("Referrer-Policy", "no-referrer");
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    } catch {
      return new Response("Erreur", {
        status: 500,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }
  });
}

function allowedRendererUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    const devUrl = !app.isPackaged ? process.env.STOCKAT_DEV_URL : "";
    if (devUrl) {
      return url.origin === new URL(devUrl).origin;
    }
    return (
      `${url.protocol}//${url.hostname}` === LOCAL_ORIGIN &&
      !url.username &&
      !url.password &&
      !url.port
    );
  } catch {
    return false;
  }
}

/** Rejects IPC calls that do not originate from the trusted main renderer frame. */
function assertTrustedIpc(event) {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame || !allowedRendererUrl(frame.url)) {
    throw new Error("Appel refuse depuis une origine non autorisee.");
  }
}

/** Locks down browser permissions, popups, webviews, and external navigations. */
function installSessionSecurity(window) {
  const { session } = window.webContents;
  session.setPermissionCheckHandler(() => false);
  session.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  session.setDevicePermissionHandler(() => false);
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-attach-webview", (event) => event.preventDefault());
  window.webContents.on("will-navigate", (event, targetUrl) => {
    if (!allowedRendererUrl(targetUrl)) event.preventDefault();
  });
}

module.exports = {
  assertTrustedIpc,
  installSessionSecurity,
  registerAppProtocol,
  registerPrivilegedScheme,
  rendererRoot,
};
