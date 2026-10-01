import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db, ensureSettings } from "@/lib/db";
import { withSettings } from "@/lib/settings";
import type { Movement, Product } from "@/lib/types";

const exampleProduct: Product = {
  id: "ex-tbl-001",
  reference: "TBL-001",
  referenceNormalized: "tbl-001",
  name: "Table fictive",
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
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const realProduct: Product = {
  ...exampleProduct,
  id: "11111111-1111-1111-1111-111111111111",
  reference: "CHS-TEST",
  referenceNormalized: "chs-test",
  name: "Chaise réelle",
};

const exampleMove: Movement = {
  id: "ex-move-1",
  productId: "ex-tbl-001",
  type: "entree",
  reason: "achat",
  quantity: 1,
  unitPrice: 100,
  date: "2026-01-02T00:00:00.000Z",
  party: "",
  note: "",
  createdAt: "2026-01-02T00:00:00.000Z",
};

beforeEach(async () => {
  await db.delete();
  await db.open();
});

afterAll(async () => {
  await db.delete();
});

describe("ouverture du registre", () => {
  it("retire un ancien catalogue d'exemple et garde les fiches réelles", async () => {
    await db.settings.put(withSettings({ exampleLoaded: 1, onboarded: 1, businessName: "Atelier" }));
    await db.products.bulkAdd([exampleProduct, realProduct]);
    await db.movements.add(exampleMove);
    await db.parties.add({
      id: "ex-cli-1",
      kind: "client",
      name: "Client fictif",
      phone: "",
      email: "",
      address: "",
      note: "",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });

    const settings = await ensureSettings();
    expect(settings.exampleLoaded).toBe(0);
    expect(settings.businessName).toBe("Atelier");
    expect(await db.products.toArray()).toEqual([expect.objectContaining({ id: realProduct.id, name: "Chaise réelle" })]);
    expect(await db.movements.count()).toBe(0);
    expect(await db.parties.count()).toBe(0);
  });
});
