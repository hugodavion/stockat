import { createRequire } from "module";
import { createServer } from "http";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { createPhotoLan, rankAddress } = require("../../electron/photoLan.cjs") as {
  createPhotoLan: (options: {
    port?: number;
    html?: string;
    addresses?: () => string[];
    getItems: () => Promise<unknown> | unknown;
    getPhoto: (id: string) => Promise<unknown> | unknown;
    savePhoto: (id: string, file: { buffer: Buffer; type: string }) => Promise<unknown> | unknown;
    maxBytes?: number;
    maxUploads?: number;
  }) => {
    start: () => Promise<{ port: number; code: string; addresses: string[]; urls: string[] }>;
    stop: () => Promise<void>;
    info: () => { urls: string[] } | null;
  };
  rankAddress: (address: string) => number;
};

const sessions: Array<{ stop: () => Promise<void> }> = [];

afterEach(async () => {
  await Promise.all(sessions.splice(0).map((session) => session.stop()));
});

function jpeg(extra = 0) {
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xd9]), Buffer.alloc(extra)]);
}

async function request(port: number, path: string, init: RequestInit & { code?: string } = {}) {
  const headers = new Headers(init.headers);
  if (init.code) headers.set("X-Stockat-Code", init.code);
  return fetch(`http://127.0.0.1:${port}${path}`, { ...init, headers });
}

describe("photo LAN", () => {
  it("refuse un mauvais code et n'enregistre rien", async () => {
    let saved = 0;
    const session = createPhotoLan({
      port: 0,
      html: "<!doctype html><title>Photos</title>",
      addresses: () => ["192.168.1.20"],
      getItems: () => [],
      getPhoto: () => null,
      savePhoto: () => {
        saved += 1;
        return {};
      },
    });
    sessions.push(session);
    const info = await session.start();
    const page = await request(info.port, "/");
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("Photos");
    const denied = await request(info.port, "/api/items", { code: "000000" });
    expect(denied.status).toBe(401);
    const posted = await request(info.port, "/api/items/p1/photo", {
      method: "POST",
      code: "000000",
      body: jpeg(),
    });
    expect(posted.status).toBe(401);
    // Lock out after 10 bad codes in a minute (anti brute-force).
    for (let i = 0; i < 8; i += 1) {
      await request(info.port, "/api/items", { code: "000000" });
    }
    const locked = await request(info.port, "/api/items", { code: info.code });
    expect(locked.status).toBe(429);
    expect(saved).toBe(0);
  });

  it("liste les articles et enregistre une image reconnue", async () => {
    const received: Array<{ id: string; type: string; bytes: number }> = [];
    const session = createPhotoLan({
      port: 0,
      addresses: () => ["10.0.0.8", "192.168.0.12", "169.254.4.4", "172.20.1.1"],
      getItems: () => [{ id: "p1", reference: "TBL-1", name: "Table", hasPhoto: false, secret: "non" }],
      getPhoto: () => "data:image/jpeg;base64,/9j/ww==",
      savePhoto: (id, file) => {
        received.push({ id, type: file.type, bytes: file.buffer.length });
        return { reference: "TBL-1", name: "Table" };
      },
    });
    sessions.push(session);
    const info = await session.start();
    expect(info.addresses).toEqual(["192.168.0.12", "10.0.0.8", "172.20.1.1"]);
    expect(info.urls[0]).toBe(`http://192.168.0.12:${info.port}/?c=${info.code}`);
    const listed = await request(info.port, "/api/items", { code: info.code });
    expect(await listed.json()).toEqual({
      items: [{ id: "p1", reference: "TBL-1", name: "Table", hasPhoto: false }],
    });
    const posted = await request(info.port, "/api/items/p1/photo", {
      method: "POST",
      code: info.code,
      headers: { "Content-Type": "text/plain" },
      body: jpeg(),
    });
    expect(posted.status).toBe(200);
    expect(received).toEqual([{ id: "p1", type: "image/jpeg", bytes: 4 }]);
    const foreign = await request(info.port, "/api/items/p1/photo", {
      method: "POST",
      code: info.code,
      body: Buffer.from("pas une image"),
    });
    expect(foreign.status).toBe(415);
    const heic = Buffer.alloc(16);
    heic.write("ftyp", 4, "ascii");
    heic.write("heic", 8, "ascii");
    const apple = await request(info.port, "/api/items/p1/photo", {
      method: "POST",
      code: info.code,
      body: heic,
    });
    expect(apple.status).toBe(415);
    expect((await apple.json()).error).toContain("HEIC");
    expect(received).toEqual([{ id: "p1", type: "image/jpeg", bytes: 4 }]);
    const photo = await request(info.port, "/api/items/p1/photo", { code: info.code });
    expect(photo.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await photo.arrayBuffer()).subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  });

  it("limite la taille et la fréquence, puis se ferme", async () => {
    const session = createPhotoLan({
      port: 0,
      addresses: () => ["192.168.1.2"],
      maxBytes: 8,
      maxUploads: 1,
      getItems: () => [],
      getPhoto: () => null,
      savePhoto: () => ({ reference: "A", name: "A" }),
    });
    sessions.push(session);
    const info = await session.start();
    const tooBig = await request(info.port, "/api/items/p1/photo", {
      method: "POST",
      code: info.code,
      body: jpeg(20),
    });
    expect(tooBig.status).toBe(413);
    const first = await request(info.port, "/api/items/p1/photo", {
      method: "POST",
      code: info.code,
      body: jpeg(),
    });
    expect(first.status).toBe(200);
    const second = await request(info.port, "/api/items/p1/photo", {
      method: "POST",
      code: info.code,
      body: jpeg(),
    });
    expect(second.status).toBe(429);
    const port = info.port;
    await session.stop();
    expect(session.info()).toBeNull();
    await expect(request(port, "/")).rejects.toThrow();
  });

  it("classe les adresses de la boutique avant les autres", () => {
    expect(rankAddress("192.168.1.1")).toBeLessThan(rankAddress("10.0.0.1"));
    expect(rankAddress("10.0.0.1")).toBeLessThan(rankAddress("172.16.0.1"));
  });
});

describe("port occupé", () => {
  it("bascule sur un port libre", async () => {
    const taken = createServer();
    await new Promise<void>((resolve) => taken.listen(0, "0.0.0.0", resolve));
    const occupied = (taken.address() as { port: number }).port;
    try {
      const session = createPhotoLan({
        port: occupied,
        addresses: () => ["127.0.0.1"],
        getItems: () => [],
        getPhoto: () => null,
        savePhoto: () => ({}),
      });
      sessions.push(session);
      const info = await session.start();
      expect(info.port).not.toBe(occupied);
      expect(info.port).toBeGreaterThan(0);
    } finally {
      await new Promise<void>((resolve) => taken.close(() => resolve()));
    }
  });
});
