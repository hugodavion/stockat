import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import { InventoryDB } from "@/lib/db";
import type { Movement, Product } from "@/lib/types";

const names: string[] = [];

afterEach(async () => {
  for (const name of names.splice(0)) await Dexie.delete(name);
});

const product: Product = {
  id: "p1",
  reference: "tbl-001",
  name: "Table",
  description: "",
  category: "Table",
  purchasePrice: 100,
  salePrice: 250,
  initialStock: 1,
  alertThreshold: 0,
  photo: null,
  notes: "",
  status: "en_stock",
  archived: 0,
  createdAt: "2025-01-01T00:00:00.000Z",
  updatedAt: "2025-01-01T00:00:00.000Z",
};

const movement: Movement = {
  id: "m1",
  productId: "p1",
  type: "sortie",
  reason: "vente",
  quantity: 1,
  unitPrice: 250,
  date: "2025-02-01T00:00:00.000Z",
  party: "Mme Martin",
  note: "",
  createdAt: "2025-02-01T00:00:00.000Z",
};

describe("migrations du registre", () => {
  it.each([1, 2, 3])("migre sans perte un registre v%s vers la derniere version", async (version) => {
    const name = `stockat-migration-v${version}-${crypto.randomUUID()}`;
    names.push(name);
    const old = new Dexie(name);
    if (version === 1) {
      old.version(1).stores({
        products: "id, reference, category, archived, name",
        movements: "id, productId, date, type, reason",
        settings: "id",
      });
    } else if (version === 2) {
      old.version(2).stores({
        products: "id, reference, category, archived, name, status",
        movements: "id, productId, date, type, reason, partyId",
        settings: "id",
        parties: "id, kind, name",
      });
    } else {
      old.version(3).stores({
        products: "id, &referenceNormalized, reference, category, archived, name, status",
        movements: "id, productId, date, type, reason, partyId, receiptNumber, voidedAt",
        settings: "id",
        parties: "id, kind, name, [kind+nameNormalized]",
      });
    }
    await old.open();
    await old.table("products").add({
      ...product,
      ...(version >= 3 ? { referenceNormalized: "tbl-001" } : {}),
    });
    await old.table("movements").add({
      ...movement,
      ...(version >= 3
        ? {
            unitPriceCents: 25_000,
            unitCost: 100,
            unitCostCents: 10_000,
            vatRate: 20,
            pricesAreTtc: 1,
            receiptNumber: "INV-2025-000001",
            productReference: "tbl-001",
            productName: "Table",
            migrationQuality: "exact",
          }
        : {}),
    });
    old.close();

    const migrated = new InventoryDB(name);
    await migrated.open();
    expect(migrated.verno).toBe(8);
    expect(await migrated.products.get("p1")).toMatchObject({
      referenceNormalized: "tbl-001",
      material: "",
      condition: "non_renseigne",
    });
    expect(await migrated.movements.get("m1")).toMatchObject({
      saleId: "legacy-sale:m1",
      productReference: "tbl-001",
    });
    expect(await migrated.sales.get("legacy-sale:m1")).toMatchObject({
      customerName: "Mme Martin",
      status: "active",
    });
    migrated.close();
  });

  it("deplace la photo d'un registre 1.1.3 (v4) dans la table photos, sans rien perdre", async () => {
    const name = `stockat-migration-v4-${crypto.randomUUID()}`;
    names.push(name);
    const PHOTO = "data:image/jpeg;base64,/9j/AAAA";
    // Base telle qu'elle existe chez un client en 1.1.3.
    const old = new Dexie(name);
    old.version(4).stores({
      products: "id, &referenceNormalized, reference, category, archived, name, status, storageLocation",
      movements:
        "id, productId, date, type, reason, partyId, receiptNumber, voidedAt, saleId, inventorySessionId, [partyId+date]",
      settings: "id",
      parties: "id, kind, name, [kind+nameNormalized]",
      sales: "id, receiptNumber, date, partyId, status, paymentMethod, deliveryStatus, [partyId+date]",
      reservations: "id, productId, partyId, status, expiresAt, [productId+status], [partyId+createdAt]",
      restorationCosts: "id, productId, date, kind, voidedAt, [productId+date]",
      inventorySessions: "id, status, startedAt",
      inventoryCounts: "id, sessionId, productId, movementId, &[sessionId+productId]",
    });
    await old.open();
    await old.table("products").bulkAdd([
      { ...product, referenceNormalized: "tbl-001", photo: PHOTO, material: "Chêne", widthCm: 180 },
      { ...product, id: "p2", reference: "chs-001", referenceNormalized: "chs-001", photo: null },
    ]);
    await old.table("sales").add({ id: "s1", receiptNumber: "INV-2025-000001", date: movement.date, status: "active" });
    await old.table("movements").add({ ...movement, saleId: "s1", unitPriceCents: 25_000, unitCostCents: 10_000, vatRate: 20 });
    old.close();

    const migrated = new InventoryDB(name);
    await migrated.open();
    expect(migrated.verno).toBe(8);
    const table = await migrated.products.get("p1");
    expect(table).toMatchObject({ photo: null, material: "Chêne", widthCm: 180 });
    expect(table?.photoIds).toHaveLength(1);
    expect(await migrated.photos.get(table!.photoIds![0])).toMatchObject({ productId: "p1", dataUrl: PHOTO });
    expect((await migrated.products.get("p2"))?.photoIds).toBeUndefined();
    expect(await migrated.movements.get("m1")).toMatchObject({ saleId: "s1", unitPriceCents: 25_000 });
    expect(await migrated.sales.get("s1")).toMatchObject({ receiptNumber: "INV-2025-000001" });
    migrated.close();
  });

  it("numerote le registre des achats d'une base 1.3 (v5) dans l'ordre deja affiche, sans rien perdre", async () => {
    const name = `stockat-migration-v5-${crypto.randomUUID()}`;
    names.push(name);
    // Base telle qu'elle existe chez un client en 1.3.
    const old = new Dexie(name);
    old.version(5).stores({
      products: "id, &referenceNormalized, reference, category, archived, name, status, storageLocation",
      movements:
        "id, productId, date, type, reason, partyId, receiptNumber, voidedAt, saleId, inventorySessionId, [partyId+date]",
      settings: "id",
      parties: "id, kind, name, [kind+nameNormalized]",
      sales: "id, receiptNumber, date, partyId, status, paymentMethod, deliveryStatus, [partyId+date]",
      reservations: "id, productId, partyId, status, expiresAt, [productId+status], [partyId+createdAt]",
      restorationCosts: "id, productId, date, kind, voidedAt, [productId+date]",
      inventorySessions: "id, status, startedAt",
      inventoryCounts: "id, sessionId, productId, movementId, &[sessionId+productId]",
      photos: "id, productId",
    });
    await old.open();
    await old.table("products").add({ ...product, referenceNormalized: "tbl-001" });
    const purchase = { ...movement, type: "entree", reason: "achat", unitPrice: 100, party: "M. Durand" };
    await old.table("movements").bulkAdd([
      { ...purchase, id: "a-late", date: "2025-03-10T10:00:00.000Z", createdAt: "2025-03-10T10:00:00.000Z" },
      { ...purchase, id: "a-early", date: "2025-01-05T10:00:00.000Z", createdAt: "2025-03-11T09:00:00.000Z" },
      { ...purchase, id: "a-void", date: "2025-02-01T10:00:00.000Z", createdAt: "2025-02-01T10:00:00.000Z", voidedAt: "2025-02-02T10:00:00.000Z" },
      { ...movement, id: "sale", saleId: "s1", unitPriceCents: 25_000 },
    ]);
    old.close();

    const migrated = new InventoryDB(name);
    await migrated.open();
    expect(migrated.verno).toBe(8);
    // Same order as the register showed before (by date), voided purchase included.
    expect((await migrated.movements.get("a-early"))?.registerNumber).toBe(1);
    expect((await migrated.movements.get("a-void"))).toMatchObject({ registerNumber: 2, voidedAt: "2025-02-02T10:00:00.000Z" });
    expect((await migrated.movements.get("a-late"))).toMatchObject({ registerNumber: 3, party: "M. Durand", unitPrice: 100 });
    // Sales are not part of the register and are left untouched.
    expect(await migrated.movements.get("sale")).toMatchObject({ saleId: "s1", unitPriceCents: 25_000 });
    expect((await migrated.movements.get("sale"))?.registerNumber).toBeUndefined();
    expect(await migrated.products.get("p1")).toMatchObject({ name: "Table" });
    migrated.close();
  });

  it("ajoute la table des clotures a une base 1.4 (v6) sans rien perdre", async () => {
    const name = `stockat-migration-v6-${crypto.randomUUID()}`;
    names.push(name);
    // Base telle qu'elle existe chez un client en 1.4 (v6 only changed data, same indexes as v5).
    const old = new Dexie(name);
    old.version(6).stores({
      products: "id, &referenceNormalized, reference, category, archived, name, status, storageLocation",
      movements:
        "id, productId, date, type, reason, partyId, receiptNumber, voidedAt, saleId, inventorySessionId, [partyId+date]",
      settings: "id",
      parties: "id, kind, name, [kind+nameNormalized]",
      sales: "id, receiptNumber, date, partyId, status, paymentMethod, deliveryStatus, [partyId+date]",
      reservations: "id, productId, partyId, status, expiresAt, [productId+status], [partyId+createdAt]",
      restorationCosts: "id, productId, date, kind, voidedAt, [productId+date]",
      inventorySessions: "id, status, startedAt",
      inventoryCounts: "id, sessionId, productId, movementId, &[sessionId+productId]",
      photos: "id, productId",
    });
    await old.open();
    await old.table("products").add({ ...product, referenceNormalized: "tbl-001" });
    const sale = { id: "s1", receiptNumber: "INV-2025-0001", date: movement.date, status: "active", paymentMethod: "especes" };
    await old.table("sales").add(sale);
    await old.table("movements").bulkAdd([
      { ...movement, id: "sale", saleId: "s1", unitPriceCents: 25_000 },
      { ...movement, id: "buy", type: "entree", reason: "achat", registerNumber: 1 },
    ]);
    old.close();

    const migrated = new InventoryDB(name);
    await migrated.open();
    expect(migrated.verno).toBe(8);
    expect(await migrated.sales.get("s1")).toEqual(sale);
    expect(await migrated.movements.get("sale")).toMatchObject({ saleId: "s1", unitPriceCents: 25_000 });
    expect(await migrated.movements.get("buy")).toMatchObject({ registerNumber: 1 });
    expect(await migrated.products.get("p1")).toMatchObject({ name: "Table" });
    // Nothing is closed by the migration itself: closures are optional and made at startup.
    expect(await migrated.closures.count()).toBe(0);
    migrated.close();
  });

  it("migre sans perte un registre v7 vers v8 avec webOrders et externalOrderId", async () => {
    const name = `stockat-migration-v7-${crypto.randomUUID()}`;
    names.push(name);
    const old = new Dexie(name);
    old.version(7).stores({
      products: "id, &referenceNormalized, reference, category, archived, name, status, storageLocation",
      movements:
        "id, productId, date, type, reason, partyId, receiptNumber, voidedAt, saleId, inventorySessionId, [partyId+date]",
      settings: "id",
      parties: "id, kind, name, [kind+nameNormalized]",
      sales: "id, receiptNumber, date, partyId, status, paymentMethod, deliveryStatus, [partyId+date]",
      reservations: "id, productId, partyId, status, expiresAt, [productId+status], [partyId+createdAt]",
      restorationCosts: "id, productId, date, kind, voidedAt, [productId+date]",
      inventorySessions: "id, status, startedAt",
      inventoryCounts: "id, sessionId, productId, movementId, &[sessionId+productId]",
      photos: "id, productId",
      closures: "id, day",
    });
    await old.open();
    await old.table("products").add({ ...product, referenceNormalized: "tbl-001" });
    const sale = { id: "s1", receiptNumber: "INV-2025-0001", date: movement.date, status: "active", paymentMethod: "carte" };
    await old.table("sales").add(sale);
    const reservation = { id: "r1", productId: "p1", partyId: "c1", status: "active", expiresAt: "2027-01-01T00:00:00.000Z" };
    await old.table("reservations").add(reservation);
    old.close();

    const migrated = new InventoryDB(name);
    await migrated.open();
    expect(migrated.verno).toBe(8);
    expect(await migrated.products.get("p1")).toMatchObject({ name: "Table" });
    expect(await migrated.sales.get("s1")).toEqual(sale);
    expect(await migrated.reservations.get("r1")).toEqual(reservation);
    expect(await migrated.webOrders.count()).toBe(0);
    expect(await migrated.sales.where("externalOrderId").equals("ord-1").first()).toBeUndefined();
    expect(await migrated.reservations.where("externalOrderId").equals("res-1").first()).toBeUndefined();
    migrated.close();
  });
});
