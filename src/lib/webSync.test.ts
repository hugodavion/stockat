import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { checkClosures, closeDays, closureMismatch } from "@/lib/closures";
import { db, ensureSettings, saveSettings } from "@/lib/db";
import { buildReceiptsBook } from "@/lib/receiptsBook";
import {
  buildCatalogSnapshot,
  dismissWebOrder,
  importWebOrder,
  publishAllSellableProducts,
  retryWebOrder,
  runWebSyncCycle,
  setProductsWebPublished,
  type WebSyncTransport,
} from "@/lib/webSync";
import type { Product } from "@/lib/types";

const baseProduct: Product = {
  id: "p1",
  reference: "M001",
  referenceNormalized: "m001",
  name: "Buffet chêne",
  description: "Beau buffet",
  category: "Buffets",
  purchasePrice: 120,
  salePrice: 300,
  initialStock: 1,
  alertThreshold: 1,
  photo: null,
  photoIds: ["ph1", "ph2"],
  notes: "Note interne secrète",
  storageLocation: "Allée B",
  provenance: "Brocante locale",
  supplierInvoiceNumber: "F-123",
  status: "en_stock",
  webPublished: true,
  archived: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function makeTransport(overrides: Partial<WebSyncTransport> = {}): WebSyncTransport {
  return {
    status: async () => ({ ok: true, protocolVersion: 1, siteName: "Site test", knownPhotoIds: [] }),
    fetchOrders: async () => ({ orders: [] }),
    uploadPhoto: async () => undefined,
    pushCatalog: async () => ({ ok: true, syncedCount: 0 }),
    ackOrder: async () => undefined,
    ...overrides,
  };
}

beforeEach(async () => {
  await db.delete();
  await db.open();
  await ensureSettings();
  await db.products.add(baseProduct);
});

afterAll(async () => {
  await db.delete();
});

describe("buildCatalogSnapshot", () => {
  it("exclut strictement les champs internes de gestion", () => {
    const snap = buildCatalogSnapshot({ products: [baseProduct], movements: [], reservations: [], syncedAt: "2026-10-01T10:00:00.000Z" });
    expect(snap.pricesAreTtc).toBe(true);
    expect(snap.items).toHaveLength(1);
    const item = snap.items[0] as unknown as Record<string, unknown>;
    for (const forbidden of [
      "purchasePrice",
      "alertThreshold",
      "notes",
      "storageLocation",
      "provenance",
      "supplierInvoiceNumber",
      "consignment",
      "vatRate",
      "vatScheme",
    ]) {
      expect(forbidden in item).toBe(false);
    }
  });

  it("filtre les articles non publiés, archivés ou à prix 0 et gère vendu/restauration", () => {
    const snap = buildCatalogSnapshot({
      products: [
        baseProduct,
        { ...baseProduct, id: "p-off", reference: "M002", webPublished: false },
        { ...baseProduct, id: "p-arch", reference: "M003", archived: 1 },
        { ...baseProduct, id: "p-zero", reference: "M004", salePrice: 0 },
        { ...baseProduct, id: "p-sold", reference: "M005", initialStock: 0, status: "vendu" },
        { ...baseProduct, id: "p-rest", reference: "M006", initialStock: 1, status: "restauration" },
      ],
      movements: [],
      reservations: [],
    });
    expect(snap.items.map((item) => item.id)).toEqual(["p1", "p-sold", "p-rest"]);
    expect(snap.items.find((item) => item.id === "p-sold")).toMatchObject({ status: "vendu", sellable: 0 });
    expect(snap.items.find((item) => item.id === "p-rest")).toMatchObject({ status: "restauration", sellable: 0 });
  });

  it("convertit les prix HT en TTC par article", async () => {
    await saveSettings({ pricesAreTtc: 0, vatRate: 20 });
    const settings = await db.settings.get("main");
    const snap = buildCatalogSnapshot({
      products: [
        { ...baseProduct, salePrice: 100 },
        { ...baseProduct, id: "p-55", reference: "M002", salePrice: 100, vatScheme: "normale", vatRate: 5.5 },
      ],
      movements: [],
      reservations: [],
      settings,
    });
    expect(snap.items.find((item) => item.id === "p1")?.salePriceCents).toBe(12_000);
    expect(snap.items.find((item) => item.id === "p-55")?.salePriceCents).toBe(10_550);
  });
});

describe("importWebOrder", () => {
  it("importe une vente web en notant l'écart de prix et sans altérer les clôtures SHA-256", async () => {
    const oldSaleDate = "2026-10-01T12:00:00.000Z";
    const line = {
      id: "vente:s-old",
      kind: "vente" as const,
      date: oldSaleDate,
      day: "2026-10-01",
      receiptNumber: "INV-2026-000001",
      customer: "Client",
      label: "Ancienne vente",
      amountCents: 10_000,
      payment: "especes" as const,
    };
    const closures = await closeDays([line], [], new Date("2026-12-21T10:00:00.000Z"));
    await db.closures.bulkAdd(closures);
    await saveSettings({ closeDays: true });

    const now = new Date("2026-12-21T10:00:00.000Z");
    const result = await importWebOrder(
      {
        externalOrderId: "web-ord-1",
        kind: "sale",
        createdAt: "2026-10-01T14:00:00.000Z",
        customer: { name: "Camille", email: "camille@exemple.fr", phone: "0600000000", address: "1 rue A" },
        lines: [{ productId: "p1", quantity: 1, unitPriceCents: 28_000 }],
        payment: { method: "carte", reference: "pay_1" },
        delivery: { status: "a_planifier", address: "1 rue A", feeCents: 2_000, note: "RDC" },
        note: "Commande #1",
      },
      now,
    );
    expect(result.outcome).toBe("imported");
    const sale = await db.sales.get(result.localId!);
    expect(sale?.date.slice(0, 10)).toBe(now.toISOString().slice(0, 10));
    expect(sale?.note).toContain("2026-10-01");
    expect(sale?.note).toContain("280.00");

    expect(await checkClosures(await db.closures.toArray())).toBeNull();
    const book = buildReceiptsBook({
      sales: await db.sales.toArray(),
      movements: await db.movements.toArray(),
      reservations: await db.reservations.toArray(),
      products: await db.products.toArray(),
    });
    expect(closureMismatch([line, ...book], await db.closures.toArray())).toBeNull();
  });

  it("met en conflit une réservation sans nom client ou avec échéance dépassée", async () => {
    const now = new Date("2026-12-21T10:00:00.000Z");
    const noName = await importWebOrder(
      {
        externalOrderId: "web-res-noname",
        kind: "reservation",
        createdAt: now.toISOString(),
        expiresAt: "2026-12-28T10:00:00.000Z",
        customer: { name: "  " },
        line: { productId: "p1", quantity: 1, unitPriceCents: 30_000 },
        deposit: { amountCents: 0 },
      },
      now,
    );
    expect(noName.outcome).toBe("conflict");

    const expired = await importWebOrder(
      {
        externalOrderId: "web-res-exp",
        kind: "reservation",
        createdAt: now.toISOString(),
        expiresAt: "2026-12-01T10:00:00.000Z",
        customer: { name: "Luc" },
        line: { productId: "p1", quantity: 1, unitPriceCents: 30_000 },
        deposit: { amountCents: 0 },
      },
      now,
    );
    expect(expired.outcome).toBe("conflict");
    expect(await db.reservations.count()).toBe(0);
  });

  it("importe une réservation web valide sans acompte", async () => {
    const now = new Date("2026-12-21T10:00:00.000Z");
    const res = await importWebOrder(
      {
        externalOrderId: "web-res-ok",
        kind: "reservation",
        createdAt: now.toISOString(),
        expiresAt: "2026-12-28T10:00:00.000Z",
        customer: { name: "Luc Bernard", email: "luc@exemple.fr" },
        line: { productId: "p1", quantity: 1, unitPriceCents: 30_000 },
        deposit: { amountCents: 0 },
      },
      now,
    );
    expect(res.outcome).toBe("imported");
    expect(await db.reservations.count()).toBe(1);
    expect((await db.products.get("p1"))?.status).toBe("reserve");
  });
});

describe("runWebSyncCycle", () => {
  it("exécute pull -> ack -> status -> upload photos manquantes -> push catalogue et n'acquitte pas les conflits", async () => {
    const events: string[] = [];
    const acked: string[] = [];
    const uploaded: string[] = [];
    const now = new Date("2026-12-21T10:00:00.000Z");

    const transport = makeTransport({
      fetchOrders: async () => {
        events.push("fetchOrders");
        return {
          orders: [
            {
              externalOrderId: "ord-ok",
              kind: "sale",
              createdAt: now.toISOString(),
              customer: { name: "Alice" },
              lines: [{ productId: "p1", quantity: 1, unitPriceCents: 30_000 }],
              payment: { method: "carte" },
              delivery: { status: "non_requise", feeCents: 0 },
            },
            {
              externalOrderId: "ord-conflict",
              kind: "sale",
              createdAt: now.toISOString(),
              customer: { name: "Bob" },
              lines: [{ productId: "p1", quantity: 1, unitPriceCents: 30_000 }],
              payment: { method: "carte" },
              delivery: { status: "non_requise", feeCents: 0 },
            },
          ],
        };
      },
      ackOrder: async (id) => {
        events.push(`ack:${id}`);
        acked.push(id);
      },
      status: async () => {
        events.push("status");
        return { ok: true, protocolVersion: 1, knownPhotoIds: ["ph1"] };
      },
      uploadPhoto: async ({ photoId }) => {
        events.push(`upload:${photoId}`);
        uploaded.push(photoId);
      },
      pushCatalog: async (catalog) => {
        events.push("pushCatalog");
        expect(catalog.items[0]?.sellable).toBe(0);
        return { ok: true, syncedCount: catalog.items.length };
      },
    });

    const result = await runWebSyncCycle(transport, {
      now,
      loadPhoto: async (id) => `data:image/jpeg;base64,${id}`,
    });
    expect(result).toMatchObject({ imported: 1, conflicts: 1, photosUploaded: 1, catalogCount: 1 });
    expect(acked).toEqual(["ord-ok"]);
    expect(uploaded).toEqual(["ph2"]);
    expect(events.indexOf("fetchOrders")).toBeLessThan(events.indexOf("pushCatalog"));
  });

  it("ignore un appel concurrent pendant qu'un cycle est déjà en cours", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const transport = makeTransport({
      fetchOrders: async () => {
        await gate;
        return { orders: [] };
      },
    });
    const first = runWebSyncCycle(transport);
    const second = await runWebSyncCycle(transport);
    expect(second.skipped).toBe(true);
    release();
    await first;
  });

  it("permet de réessayer puis classer un conflit", async () => {
    const now = new Date("2026-12-21T10:00:00.000Z");
    await db.products.update("p1", { status: "restauration" });
    const res = await importWebOrder(
      {
        externalOrderId: "ord-retry",
        kind: "reservation",
        createdAt: now.toISOString(),
        expiresAt: "2026-12-28T10:00:00.000Z",
        customer: { name: "Claire" },
        line: { productId: "p1", quantity: 1, unitPriceCents: 30_000 },
        deposit: { amountCents: 0 },
      },
      now,
    );
    expect(res.outcome).toBe("conflict");

    const acked: Array<{ id: string; body: Record<string, unknown> }> = [];
    const transport = makeTransport({
      ackOrder: async (id, body) => {
        acked.push({ id, body });
      },
    });
    await db.products.update("p1", { status: "en_stock" });
    const retried = await retryWebOrder("ord-retry", transport, now);
    expect(retried.outcome).toBe("imported");
    expect(acked[0]).toMatchObject({ id: "ord-retry", body: { outcome: "imported" } });

    await dismissWebOrder("ord-retry", "Remboursé", transport, now);
    expect((await db.webOrders.get("ord-retry"))?.status).toBe("dismissed");
  });
});

describe("publication en masse", () => {
  it("publie et dépublie plusieurs articles en ignorant les prix nuls et archivés", async () => {
    await db.products.bulkAdd([
      { ...baseProduct, id: "p-ok", reference: "M010", referenceNormalized: "m010", webPublished: false, salePrice: 120, initialStock: 2 },
      { ...baseProduct, id: "p-zero", reference: "M011", referenceNormalized: "m011", webPublished: false, salePrice: 0, initialStock: 1 },
      { ...baseProduct, id: "p-arch", reference: "M012", referenceNormalized: "m012", webPublished: false, archived: 1, salePrice: 90, initialStock: 1 },
      { ...baseProduct, id: "p-sold", reference: "M013", referenceNormalized: "m013", webPublished: false, salePrice: 90, initialStock: 0, status: "vendu" },
    ]);

    const res = await setProductsWebPublished(["p-ok", "p-zero", "p-arch"], true);
    expect(res).toEqual({ updated: 1, skippedZeroPrice: 1, skippedArchived: 1 });
    expect((await db.products.get("p-ok"))?.webPublished).toBe(true);
    expect((await db.products.get("p-zero"))?.webPublished).toBeFalsy();
    expect((await db.products.get("p-arch"))?.webPublished).toBeFalsy();

    const unpub = await setProductsWebPublished(["p-ok"], false);
    expect(unpub.updated).toBe(1);
    expect((await db.products.get("p-ok"))?.webPublished).toBeUndefined();

    const bulk = await publishAllSellableProducts();
    expect(bulk).toEqual({ updated: 1, skippedZeroPrice: 1, skippedArchived: 0 });
    expect((await db.products.get("p-ok"))?.webPublished).toBe(true);
    expect((await db.products.get("p-sold"))?.webPublished).toBeFalsy();
  });
});
