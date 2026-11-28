import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db, ensureSettings } from "@/lib/db";
import { cancelReservation, expireReservations, saveReservation } from "@/lib/reservations";
import type { Party, Product } from "@/lib/types";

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
  alertThreshold: 0,
  photo: null,
  notes: "",
  status: "en_stock",
  archived: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const client: Party = {
  id: "c1",
  kind: "client",
  name: "Mme Martin",
  phone: "",
  email: "",
  address: "",
  note: "",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

beforeEach(async () => {
  await db.delete();
  await db.open();
  await ensureSettings();
  await db.products.add(product);
  await db.parties.add(client);
});

afterAll(async () => {
  await db.delete();
});

describe("réservations", () => {
  it("marque le meuble réservé et expire sans l’annuler", async () => {
    const past = new Date();
    past.setDate(past.getDate() + 1);
    const id = await saveReservation({
      productId: product.id,
      partyId: client.id,
      quantity: 1,
      expiresAt: past.toISOString(),
      deposit: 20,
      depositPaymentMethod: "cheque",
    });
    expect((await db.products.get(product.id))?.status).toBe("reserve");
    await expireReservations(new Date(past.getTime() + 1_000).toISOString());
    expect((await db.reservations.get(id))?.status).toBe("expired");
    expect((await db.products.get(product.id))?.status).toBe("en_stock");
  });

  it("remet le meuble en stock à l’annulation", async () => {
    const future = new Date();
    future.setDate(future.getDate() + 7);
    const id = await saveReservation({
      productId: product.id,
      partyId: client.id,
      quantity: 1,
      expiresAt: future.toISOString(),
      deposit: 0,
      depositPaymentMethod: "non_renseigne",
    });
    await cancelReservation(id);
    expect((await db.reservations.get(id))?.status).toBe("cancelled");
    expect((await db.products.get(product.id))?.status).toBe("en_stock");
  });
});
