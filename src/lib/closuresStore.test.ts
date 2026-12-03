import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { CLOSED_DAY_MESSAGE } from "@/lib/closures";
import { closePastDays, closedDayNotice } from "@/lib/closuresStore";
import { db, ensureSettings, saveSettings } from "@/lib/db";
import type { Product } from "@/lib/types";

const product = {
  id: "p1",
  reference: "TBL-001",
  referenceNormalized: "tbl-001",
  name: "Table",
  description: "",
  category: "Table",
  purchasePrice: 100,
  salePrice: 250,
  initialStock: 2,
  alertThreshold: 0,
  photo: null,
  notes: "",
  status: "en_stock",
  archived: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
} as Product;

const now = new Date("2026-12-11T10:00:00");
const daysAgo = (n: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - n, 12).toISOString();

beforeEach(async () => {
  await db.delete();
  await db.open();
  await ensureSettings();
  await db.products.add(product);
  // Two sales already stored: 10 days ago and yesterday.
  for (const [id, date] of [["s-old", daysAgo(10)], ["s-new", daysAgo(1)]]) {
    await db.sales.add({
      id, receiptNumber: `INV-${id}`, date, customerName: "", customerAddress: "", customerPhone: "",
      customerEmail: "", paymentMethod: "especes", paymentReference: "", deliveryStatus: "non_requise",
      deliveryAddress: "", deliveryFeeCents: 0, deliveryNote: "", businessName: "", businessOwnerName: "",
      businessAddress: "", businessPhone: "", businessSiret: "", note: "", status: "active", createdAt: date, updatedAt: date,
    });
    await db.movements.add({
      id: `m-${id}`, saleId: id, productId: "p1", type: "sortie", reason: "vente", quantity: 1, unitPrice: 250,
      unitPriceCents: 25_000, date, party: "", note: "", createdAt: date,
    });
  }
});

afterAll(async () => {
  await db.delete();
});

describe("clotures enregistrees", () => {
  it("ne cloture rien tant que le reglage est desactive", async () => {
    expect(await closePastDays(now)).toBe(0);
    expect(await db.closures.count()).toBe(0);
    expect(await closedDayNotice(daysAgo(10), now)).toBe("");
  });

  it("cloture les journees de plus de 7 jours une seule fois", async () => {
    await saveSettings({ closeDays: true });
    expect(await closePastDays(now)).toBe(1);
    expect(await closePastDays(now)).toBe(0);
    expect(await db.closures.toArray()).toMatchObject([{ totalCents: 25_000, count: 1 }]);
  });

  it("previent quand la date d'une vente est dans une journee cloturee", async () => {
    await saveSettings({ closeDays: true });
    expect(await closedDayNotice(daysAgo(10), now)).toBe(CLOSED_DAY_MESSAGE);
    expect(await closedDayNotice(daysAgo(1), now)).toBe("");
  });
});
