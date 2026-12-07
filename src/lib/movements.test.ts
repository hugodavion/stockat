import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db, ensureSettings, saveSettings } from "@/lib/db";
import { saveMovement, voidMovement } from "@/lib/movements";
import { stockOf } from "@/lib/stock";
import type { Product } from "@/lib/types";

const product: Product = {
  id: "p1",
  reference: "TBL-001",
  referenceNormalized: "tbl-001",
  name: "Table",
  description: "",
  category: "Table",
  purchasePrice: 100,
  salePrice: 250,
  initialStock: 1,
  alertThreshold: 1,
  photo: null,
  notes: "",
  status: "en_stock",
  archived: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

beforeEach(async () => {
  await db.delete();
  await db.open();
  await ensureSettings();
  await db.products.add(product);
});

afterAll(async () => {
  await db.delete();
});

describe("service des mouvements", () => {
  it("fige coût, TVA, article et numéro de bon dans une transaction", async () => {
    const id = await saveMovement({
      productId: product.id,
      type: "sortie",
      reason: "vente",
      quantity: 1,
      unitPrice: 250,
      date: "2026-09-17T12:00:00.000Z",
      party: "Mme Martin",
      note: "",
    });
    const sale = await db.movements.get(id);
    expect(sale).toMatchObject({
      unitPriceCents: 25_000,
      unitCostCents: 10_000,
      vatRate: 20,
      productReference: "TBL-001",
      productName: "Table",
      receiptNumber: "INV-2026-000001",
      migrationQuality: "exact",
    });
    expect(await db.parties.count()).toBe(1);
  });

  it("refuse une sortie supérieure au stock", async () => {
    await expect(
      saveMovement({
        productId: product.id,
        type: "sortie",
        reason: "vente",
        quantity: 2,
        unitPrice: 250,
        date: "2026-09-17T12:00:00.000Z",
        party: "",
        note: "",
      }),
    ).rejects.toThrow("Stock insuffisant");
    expect(await db.movements.count()).toBe(0);
  });

  it("annule sans supprimer et restaure le stock", async () => {
    const id = await saveMovement({
      productId: product.id,
      type: "sortie",
      reason: "vente",
      quantity: 1,
      unitPrice: 250,
      date: "2026-09-17T12:00:00.000Z",
      party: "",
      note: "",
    });
    await voidMovement(id);
    const movements = await db.movements.toArray();
    expect(movements).toHaveLength(1);
    expect(movements[0].voidedAt).toBeTruthy();
    expect(stockOf(product, movements).available).toBe(1);
  });

  it("donne un numero fixe de registre a chaque achat, et un nouveau a sa correction", async () => {
    const purchase = {
      productId: product.id,
      type: "entree" as const,
      reason: "achat" as const,
      quantity: 1,
      unitPrice: 40,
      date: "2026-09-10T12:00:00.000Z",
      party: "M. Durand",
      note: "",
    };
    const first = await saveMovement(purchase);
    const second = await saveMovement({ ...purchase, date: "2026-09-01T12:00:00.000Z" });
    expect((await db.movements.get(first))?.registerNumber).toBe(1);
    expect((await db.movements.get(second))?.registerNumber).toBe(2);
    // A correction crosses out the old line (it keeps its number) and adds a new one.
    const fixed = await saveMovement({ ...purchase, unitPrice: 45, editingId: first });
    expect(await db.movements.get(first)).toMatchObject({ registerNumber: 1 });
    expect((await db.movements.get(first))?.voidedAt).toBeTruthy();
    expect((await db.movements.get(fixed))?.registerNumber).toBe(3);
  });
});

const closedAgo = (n: number) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, 12).toISOString();
};
const sameLocalDay = (iso: string, ref: Date) => new Date(iso).toDateString() === ref.toDateString();

describe("journees cloturees", () => {
  const move = (date: string, type: "entree" | "sortie", reason: "achat" | "vente") =>
    saveMovement({ productId: product.id, type, reason, quantity: 1, unitPrice: 250, date, party: "Mme Martin", note: "" });

  it("enregistre aujourd'hui une vente simple datee d'une journee cloturee", async () => {
    await saveSettings({ closeDays: true });
    const id = await move(closedAgo(20), "sortie", "vente");
    expect(sameLocalDay((await db.movements.get(id))!.date, new Date())).toBe(true);
  });

  it("garde la date d'une vente simple des 7 derniers jours", async () => {
    await saveSettings({ closeDays: true });
    const date = closedAgo(3);
    expect((await db.movements.get(await move(date, "sortie", "vente")))?.date).toBe(date);
  });

  it("garde la date d'un achat, meme ancien", async () => {
    await saveSettings({ closeDays: true });
    const date = closedAgo(20);
    expect((await db.movements.get(await move(date, "entree", "achat")))?.date).toBe(date);
  });

  it("fige la TVA de l'article sur une vente, pas sur un achat", async () => {
    await saveSettings({ vatRate: 20, vatMarginScheme: true });
    await db.products.update(product.id, { vatScheme: "normale", vatRate: 10 });
    const saleId = await saveMovement({
      productId: product.id,
      type: "sortie",
      reason: "vente",
      quantity: 1,
      unitPrice: 110,
      date: "2026-09-17T12:00:00.000Z",
      party: "",
      note: "",
    });
    expect(await db.movements.get(saleId)).toMatchObject({ vatRate: 10, vatScheme: "normale" });
    const buyId = await saveMovement({
      productId: product.id,
      type: "entree",
      reason: "achat",
      quantity: 1,
      unitPrice: 50,
      date: "2026-09-17T12:00:00.000Z",
      party: "",
      note: "",
    });
    const buy = await db.movements.get(buyId);
    expect(buy?.vatRate).toBe(20);
    expect(buy?.vatScheme).toBeUndefined();
  });

  it("garde la TVA figée quand on corrige une vente", async () => {
    const id = await saveMovement({
      productId: product.id,
      type: "sortie",
      reason: "vente",
      quantity: 1,
      unitPrice: 120,
      date: "2026-09-17T12:00:00.000Z",
      party: "",
      note: "",
    });
    await db.products.update(product.id, { vatScheme: "normale", vatRate: 10 });
    const fixedId = await saveMovement({
      editingId: id,
      productId: product.id,
      type: "sortie",
      reason: "vente",
      quantity: 1,
      unitPrice: 130,
      date: "2026-09-17T12:00:00.000Z",
      party: "",
      note: "",
    });
    expect(await db.movements.get(fixedId)).toMatchObject({ vatRate: 20, vatScheme: "normale", unitPrice: 130 });
  });

  it("refuse de vendre un article en dépôt-vente par saveMovement et d'annuler une entrée qui rendrait le stock négatif", async () => {
    await db.products.update(product.id, {
      consignment: {
        partyId: "dep-1",
        depositId: "d-1",
        commissionPercent: 30,
      },
    });
    await expect(
      saveMovement({
        productId: product.id,
        type: "sortie",
        reason: "vente",
        quantity: 1,
        unitPrice: 200,
        date: "2026-09-17T12:00:00.000Z",
        party: "",
        note: "",
      }),
    ).rejects.toThrow("dépôt-vente");

    await db.products.update(product.id, { consignment: undefined, initialStock: 0 });
    const entryId = await saveMovement({
      productId: product.id,
      type: "entree",
      reason: "achat",
      quantity: 2,
      unitPrice: 50,
      date: "2026-09-10T12:00:00.000Z",
      party: "",
      note: "",
    });
    await saveMovement({
      productId: product.id,
      type: "sortie",
      reason: "vente",
      quantity: 2,
      unitPrice: 100,
      date: "2026-09-17T12:00:00.000Z",
      party: "",
      note: "",
    });
    await expect(voidMovement(entryId)).rejects.toThrow("dépendent déjà de ce stock");
  });
});
