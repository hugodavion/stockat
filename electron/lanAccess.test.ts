import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const {
  createLanAccessServer,
  createLanSessionStore,
  isAllowedHost,
  isAllowedLanIp,
} = require("./lanAccess.cjs");

const tempDirs: string[] = [];
const activeServers: Array<{ stop: () => Promise<unknown> }> = [];

function makeTempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stockat-lan-"));
  tempDirs.push(dir);
  const storePath = path.join(dir, "lan-access.json");
  const staticRoot = path.join(dir, "out");
  fs.mkdirSync(staticRoot, { recursive: true });
  fs.writeFileSync(path.join(staticRoot, "index.html"), "<html><head></head><body>Stockat</body></html>");
  fs.writeFileSync(path.join(staticRoot, "manifest.json"), '{"name":"Stockat"}');
  fs.writeFileSync(path.join(staticRoot, "logo.png"), Buffer.from([137, 80, 78, 71]));
  return { storePath, staticRoot };
}

afterEach(async () => {
  for (const srv of activeServers.splice(0)) await srv.stop();
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("lanAccess security helpers", () => {
  it("autorise uniquement les IP LAN privées, loopback et Tailscale", () => {
    for (const ok of ["127.0.0.1", "192.168.1.42", "10.0.0.8", "172.16.0.1", "172.31.255.1", "100.64.0.12", "::ffff:192.168.0.10", "::1"]) {
      expect(isAllowedLanIp(ok)).toBe(true);
    }
    for (const bad of ["8.8.8.8", "203.0.113.10", "172.32.0.1", "100.63.0.1", ""]) {
      expect(isAllowedLanIp(bad)).toBe(false);
    }
  });

  it("refuse les en-têtes Host inconnus (anti-DNS-rebinding)", () => {
    expect(isAllowedHost("127.0.0.1:47322", 47322, ["192.168.1.42"])).toBe(true);
    expect(isAllowedHost("192.168.1.42:47322", 47322, ["192.168.1.42"])).toBe(true);
    expect(isAllowedHost("evil.example.com:47322", 47322, ["192.168.1.42"])).toBe(false);
    expect(isAllowedHost("192.168.1.42:9999", 47322, ["192.168.1.42"])).toBe(false);
  });
});

describe("createLanAccessServer", () => {
  it("verrouille l'accès sans session, permet le pairing unique, protège contre CSRF et révoque immédiatement", async () => {
    const { storePath, staticRoot } = makeTempStore();
    const store = createLanSessionStore(storePath);
    let rpcCount = 0;

    const srv = createLanAccessServer({
      store,
      pairHtml: "<html>PAIR</html>",
      staticRoot,
      port: 0,
      addresses: () => ["192.168.1.42"],
      onState: async () => ({ products: [], version: 1 }),
      onPhoto: async () => "data:image/jpeg;base64,/9j/AAAA",
      onBackup: async () => ({ version: 6, products: [] }),
      onRpc: async (method: string) => {
        rpcCount += 1;
        return { ok: true, result: { method } };
      },
    });
    activeServers.push(srv);
    const info = await srv.start();
    const base = `http://127.0.0.1:${info.port}`;

    // Public shell assets & /pair allowed without session
    expect((await fetch(`${base}/pair`)).status).toBe(200);
    expect((await fetch(`${base}/manifest.json`)).status).toBe(200);
    expect((await fetch(`${base}/logo.png`)).status).toBe(200);

    // Private routes blocked without session
    expect((await fetch(`${base}/api/lan/state`)).status).toBe(401);
    const htmlRedirect = await fetch(`${base}/`, { headers: { Accept: "text/html" }, redirect: "manual" });
    expect(htmlRedirect.status).toBe(302);
    expect(htmlRedirect.headers.get("location")).toBe("/pair");

    // Host header mismatch blocked (DNS rebinding)
    const rebindStatus = await new Promise<number>((resolve, reject) => {
      const http = require("http");
      const req = http.request({ host: "127.0.0.1", port: info.port, path: "/pair", headers: { Host: `evil.com:${info.port}` } }, (res: { statusCode: number; resume: () => void }) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on("error", reject);
      req.end();
    });
    expect(rebindStatus).toBe(403);

    // Pair with one-time PIN
    const pair = srv.createPairing();
    const pairRes = await fetch(`${base}/api/lan/pair`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: pair.pin, deviceName: "iPad Boutique" }),
    });
    expect(pairRes.status).toBe(200);
    const setCookie = pairRes.headers.get("set-cookie") || "";
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    const cookie = setCookie.split(";")[0];
    const rawToken = decodeURIComponent(cookie.split("=")[1]);

    // Disk store contains only SHA-256 hash, never raw token
    const persisted = fs.readFileSync(storePath, "utf8");
    expect(persisted).not.toContain(rawToken);

    // Reusing the same PIN fails
    const reuseRes = await fetch(`${base}/api/lan/pair`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: pair.pin, deviceName: "Attacker" }),
    });
    expect(reuseRes.status).toBe(401);

    // Authenticated HTML injects stockat-lan meta tag
    const appHtml = await (await fetch(`${base}/`, { headers: { Cookie: cookie, Accept: "text/html" } })).text();
    expect(appHtml).toContain('name="stockat-lan" content="1"');

    // CSRF protection: missing X-Stockat-Lan rejected
    const noCsrf = await fetch(`${base}/api/lan/rpc`, {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ method: "saveSale", args: {} }),
    });
    expect(noCsrf.status).toBe(403);
    expect(rpcCount).toBe(0);

    // Cross-site Origin rejected
    const badOrigin = await fetch(`${base}/api/lan/rpc`, {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json", "X-Stockat-Lan": "1", Origin: "http://evil.example" },
      body: JSON.stringify({ method: "saveSale", args: {} }),
    });
    expect(badOrigin.status).toBe(403);

    // Forbidden RPC method is rejected at server layer (403) before reaching onRpc
    const forbiddenRpc = await fetch(`${base}/api/lan/rpc`, {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json", "X-Stockat-Lan": "1", Origin: base },
      body: JSON.stringify({ method: "resetAll", args: {} }),
    });
    expect(forbiddenRpc.status).toBe(403);
    expect(rpcCount).toBe(0);

    // Valid RPC passes
    const okRpc = await fetch(`${base}/api/lan/rpc`, {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json", "X-Stockat-Lan": "1", Origin: base },
      body: JSON.stringify({ method: "saveSale", args: {} }),
    });
    expect(okRpc.status).toBe(200);
    expect(rpcCount).toBe(1);

    // preventSleep preference persists cleanly
    expect(srv.setPreventSleep(true).preventSleep).toBe(true);
    expect(store.read().preventSleep).toBe(true);

    // Revoking device immediately rejects next request
    const pairJson = (await pairRes.json()) as { device: { id: string } };
    srv.revokeDevice(pairJson.device.id);
    expect((await fetch(`${base}/api/lan/state`, { headers: { Cookie: cookie } })).status).toBe(401);
  });

  it("signale portFallback si le port préféré est occupé et compresse /api/lan/state en gzip asynchrone", async () => {
    const http = require("http");
    const blocker = http.createServer((_req: unknown, res: { end: () => void }) => res.end());
    await new Promise<void>((resolve) => blocker.listen(0, "0.0.0.0", () => resolve()));
    const occupiedPort = (blocker.address() as { port: number }).port;
    try {
      const { storePath, staticRoot } = makeTempStore();
      const store = createLanSessionStore(storePath);
      const largePayload = { products: Array.from({ length: 80 }, (_, i) => ({ id: `p-${i}`, name: `Meuble ${i}` })), version: 2 };
      const srv = createLanAccessServer({
        store,
        pairHtml: "<html>PAIR</html>",
        staticRoot,
        port: occupiedPort,
        addresses: () => ["192.168.1.42"],
        onState: async () => largePayload,
        onPhoto: async () => null,
        onBackup: async () => ({ version: 6 }),
        onRpc: async () => ({ ok: true, result: null }),
      });
      activeServers.push(srv);
      const info = await srv.start();
      expect(info.portFallback).toBe(true);
      expect(info.port).not.toBe(occupiedPort);

      const base = `http://127.0.0.1:${info.port}`;
      const pair = srv.createPairing();
      const pairRes = await fetch(`${base}/api/lan/pair`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: pair.pin, deviceName: "Test Phone" }),
      });
      const cookie = (pairRes.headers.get("set-cookie") || "").split(";")[0];
      const stateRes = await fetch(`${base}/api/lan/state`, {
        headers: { Cookie: cookie, "Accept-Encoding": "gzip" },
      });
      expect(stateRes.status).toBe(200);
      const parsed = (await stateRes.json()) as { version: number; products: unknown[] };
      expect(parsed.version).toBe(2);
      expect(parsed.products).toHaveLength(80);
    } finally {
      await new Promise<void>((resolve) => blocker.close(() => resolve()));
    }
  });
});
