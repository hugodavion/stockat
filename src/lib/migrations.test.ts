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
  it.each([1, 2, 3])("migre sans perte un registre v%s vers v4", async (version) => {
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
    expect(migrated.verno).toBe(4);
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
});
