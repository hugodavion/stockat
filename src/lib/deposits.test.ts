import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { consignmentState } from "@/lib/consignment";
import { db, ensureSettings } from "@/lib/db";
import { cancelPayout, recordPayout, returnToDepositor, saveDeposit, type SaveDepositInput } from "@/lib/deposits";
import { saveMovement, voidMovement } from "@/lib/movements";
import { saveReservation } from "@/lib/reservations";
import { saveSale } from "@/lib/sales";
import { stockOf } from "@/lib/stock";

const base: SaveDepositInput = {
  date: "2026-11-20T12:00:00.000Z",
  party: "Mme Petit",
  sellerId: { documentType: "Carte d'identité", documentNumber: "CD456", documentDate: "2019-05-01", documentAuthority: "Préfecture" },
  endDate: "2027-02-20",
  lines: [
    { name: "Armoire", category: "Armoire", salePrice: 250, commissionPercent: 30 },
    { name: "Buffet", category: "Buffet", salePrice: 400, net: 300, netGuaranteed: true },
  ],
};

const now = new Date("2026-12-03T12:00:00");

async function pieces() {
  const products = await db.products.toArray();
  const movements = await db.movements.toArray();
  const byName = (name: string) => products.find((item) => item.name === name)!;
  return { products, movements, armoire: byName("Armoire"), buffet: byName("Buffet") };
}

async function sell(productId: string, unitPrice: number) {
  return saveSale({ lines: [{ productId, quantity: 1, unitPrice }], date: "2026-11-25T12:00:00.000Z", paymentMethod: "especes", deliveryStatus: "non_requise" });
}

beforeEach(async () => {
  await db.delete();
  await db.open();
  await ensureSettings();
});

afterAll(async () => {
  await db.delete();
});

describe("depots", () => {
  it("cree une fiche et un depot numerote par meuble", async () => {
    const depositId = await saveDeposit(base);
    const { products, movements, armoire, buffet } = await pieces();
    expect(products).toHaveLength(2);
    expect(armoire).toMatchObject({ purchasePrice: 0, salePrice: 250, consignment: { depositId, commissionPercent: 30, endDate: "2027-02-20" } });
    expect(buffet.consignment).toMatchObject({ netCents: 30000, netGuaranteed: true });
    expect([...movements].sort((a, b) => a.registerNumber! - b.registerNumber!).map((move) => [move.reason, move.registerNumber, move.depositId, move.vatRate])).toEqual([
      ["depot", 1, depositId, 20],
      ["depot", 2, depositId, 20],
    ]);
    expect(movements.every((move) => move.sellerId?.documentNumber === "CD456")).toBe(true);
    expect(movements[0].sellerId?.documentNumber).toBe("CD456");
    expect(stockOf(armoire, movements).available).toBe(1);
    const [party] = await db.parties.toArray();
    expect(party).toMatchObject({ kind: "deposant", name: "Mme Petit", identity: { documentNumber: "CD456" } });
    expect(armoire.consignment?.partyId).toBe(party.id);
  });

  it("refuse un depot incomplet", async () => {
    await expect(saveDeposit({ ...base, party: " " })).rejects.toThrow("Indiquez le déposant.");
    await expect(saveDeposit({ ...base, lines: [] })).rejects.toThrow("Ajoutez au moins une pièce.");
    await expect(saveDeposit({ ...base, lines: [{ ...base.lines[0], name: "" }] })).rejects.toThrow("Chaque pièce doit avoir un nom.");
    await expect(saveDeposit({ ...base, lines: [{ ...base.lines[0], salePrice: 0 }] })).rejects.toThrow("Chaque pièce doit avoir un prix de vente.");
    const noTerms = { name: "Chaise", category: "Chaise", salePrice: 50 };
    await expect(saveDeposit({ ...base, lines: [noTerms] })).rejects.toThrow("Indiquez une commission ou un net pour chaque pièce.");
    await expect(saveDeposit({ ...base, lines: [{ ...noTerms, commissionPercent: 10, net: 40 }] })).rejects.toThrow("Indiquez une commission ou un net pour chaque pièce.");
    await expect(saveDeposit({ ...base, lines: [{ ...noTerms, commissionPercent: 120 }] })).rejects.toThrow("Indiquez une commission ou un net pour chaque pièce.");
    await expect(saveDeposit({ ...base, lines: [{ ...noTerms, net: 60 }] })).rejects.toThrow("Indiquez une commission ou un net pour chaque pièce.");
    expect(await db.products.count()).toBe(0);
  });

  it("reverse au deposant seulement apres la vente, et peut l'annuler", async () => {
    await saveDeposit(base);
    const { armoire } = await pieces();
    await expect(recordPayout(armoire.id, 17500, "especes", now)).rejects.toThrow("Cette pièce n'est pas à reverser.");
    await sell(armoire.id, 250);
    await recordPayout(armoire.id, 17500, "especes", now);
    let state = await pieces();
    expect(state.armoire.consignment).toMatchObject({ paidCents: 17500, paidMethod: "especes" });
    expect(consignmentState(state.armoire, state.movements, now)).toBe("reverse");
    await cancelPayout(armoire.id);
    state = await pieces();
    expect(state.armoire.consignment?.paidAt).toBeUndefined();
    expect(consignmentState(state.armoire, state.movements, now)).toBe("a_reverser");
  });

  it("rend un invendu au deposant", async () => {
    await saveDeposit(base);
    const { buffet } = await pieces();
    await returnToDepositor(buffet.id, now);
    const state = await pieces();
    expect(consignmentState(state.buffet, state.movements, now)).toBe("rendu");
    expect(stockOf(state.buffet, state.movements).available).toBe(0);
    expect(state.buffet.archived).toBe(1);
    expect(state.movements.find((move) => move.reason === "restitution")).toMatchObject({ type: "sortie", quantity: 1 });
    await expect(returnToDepositor(buffet.id, now)).rejects.toThrow("Cette pièce ne peut plus être rendue.");
  });

  it("ne laisse pas le journal corriger ou annuler un depot ou un retour", async () => {
    await saveDeposit(base);
    const { buffet, movements } = await pieces();
    const deposit = movements.find((move) => move.productId === buffet.id)!;
    const message = "Ce mouvement se gère depuis l'onglet Dépôt-vente.";
    await expect(
      saveMovement({ editingId: deposit.id, productId: buffet.id, type: "entree", reason: "achat", quantity: 1, unitPrice: 10, date: deposit.date, party: "", note: "" }),
    ).rejects.toThrow(message);
    await expect(voidMovement(deposit.id)).rejects.toThrow(message);
    await returnToDepositor(buffet.id, now);
    const restitution = (await db.movements.toArray()).find((move) => move.reason === "restitution")!;
    await expect(voidMovement(restitution.id)).rejects.toThrow(message);
    expect((await db.movements.get(deposit.id))?.voidedAt).toBeUndefined();
  });

  it("refuse de rendre un meuble reserve", async () => {
    await saveDeposit(base);
    const { buffet } = await pieces();
    const now2 = new Date().toISOString();
    await db.parties.add({ id: "c1", kind: "client", name: "M. Leroy", phone: "", email: "", address: "", note: "", createdAt: now2, updatedAt: now2 });
    await saveReservation({ productId: buffet.id, partyId: "c1", quantity: 1, expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(), deposit: 0, depositPaymentMethod: "especes" });
    await expect(returnToDepositor(buffet.id)).rejects.toThrow("Cette pièce est réservée : annulez d'abord la réservation.");
    expect((await db.products.get(buffet.id))?.archived).toBe(0);
  });
});
