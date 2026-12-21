import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db, ensureSettings, saveSettings } from "@/lib/db";
import { saveReservation } from "@/lib/reservations";
import { buildReceiptsBook } from "@/lib/receiptsBook";
import { addRestorationCost } from "@/lib/restoration";
import { saveSale, voidSale } from "@/lib/sales";
import { stockOf } from "@/lib/stock";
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

const chair: Product = {
  ...product,
  id: "p2",
  reference: "CHS-001",
  referenceNormalized: "chs-001",
  name: "Chaise",
  initialStock: 2,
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
  await db.products.bulkAdd([product, chair]);
  await db.parties.add(client);
});

afterAll(async () => {
  await db.delete();
});

describe("ventes groupées", () => {
  it("cree le client tape dans la vente, ou reprend sa fiche existante", async () => {
    const first = await saveSale({
      lines: [{ productId: chair.id, quantity: 1, unitPrice: 80 }],
      date: "2026-10-22T12:00:00.000Z",
      customerName: "  M.  Durand ",
      paymentMethod: "especes",
      deliveryStatus: "non_requise",
    });
    expect(await db.sales.get(first)).toMatchObject({ customerName: "M. Durand" });
    const created = (await db.parties.toArray()).filter((item) => item.name === "M. Durand");
    expect(created).toHaveLength(1);
    await saveSale({
      lines: [{ productId: product.id, quantity: 1, unitPrice: 250 }],
      date: "2026-10-23T12:00:00.000Z",
      customerName: "mme martin",
      paymentMethod: "especes",
      deliveryStatus: "non_requise",
    });
    expect((await db.parties.toArray()).filter((item) => item.name.toLowerCase() === "mme martin")).toHaveLength(1);
  });

  it("écrit un seul bon pour plusieurs meubles", async () => {
    const saleId = await saveSale({
      lines: [
        { productId: product.id, quantity: 1, unitPrice: 250 },
        { productId: chair.id, quantity: 2, unitPrice: 80 },
      ],
      date: "2026-10-22T12:00:00.000Z",
      partyId: client.id,
      paymentMethod: "carte",
      deliveryStatus: "a_planifier",
      deliveryFee: 40,
    });
    const sale = await db.sales.get(saleId);
    const lines = await db.movements.where("saleId").equals(saleId).toArray();
    expect(sale).toMatchObject({
      receiptNumber: "INV-2026-000001",
      paymentMethod: "carte",
      deliveryFeeCents: 4_000,
      customerName: "Mme Martin",
      status: "active",
    });
    expect(lines).toHaveLength(2);
    expect(new Set(lines.map((line) => line.receiptNumber))).toEqual(new Set(["INV-2026-000001"]));
    expect(stockOf(product, await db.movements.toArray()).available).toBe(0);
    expect(stockOf(chair, await db.movements.toArray()).available).toBe(0);
  });

  it("intègre le coût de restauration dans la marge", async () => {
    await addRestorationCost({
      productId: product.id,
      kind: "materiaux",
      date: "2026-10-01T12:00:00.000Z",
      description: "Vernis",
      amount: 30,
    });
    const saleId = await saveSale({
      lines: [{ productId: product.id, quantity: 1, unitPrice: 250 }],
      date: "2026-10-22T12:00:00.000Z",
      paymentMethod: "especes",
      deliveryStatus: "non_requise",
    });
    const line = (await db.movements.where("saleId").equals(saleId).toArray())[0];
    expect(line.purchaseUnitCostCents).toBe(10_000);
    expect(line.restorationUnitCostCents).toBe(3_000);
    expect(line.unitCostCents).toBe(13_000);
  });

  it("convertit une réservation et refuse de vendre le stock réservé à un autre client", async () => {
    const future = new Date();
    future.setDate(future.getDate() + 7);
    const reservationId = await saveReservation({
      productId: product.id,
      partyId: client.id,
      quantity: 1,
      expiresAt: future.toISOString(),
      deposit: 50,
      depositPaymentMethod: "especes",
    });
    await expect(
      saveSale({
        lines: [{ productId: product.id, quantity: 1, unitPrice: 250 }],
        date: new Date().toISOString(),
        paymentMethod: "carte",
        deliveryStatus: "non_requise",
      }),
    ).rejects.toThrow("disponible");
    const saleId = await saveSale({
      lines: [{ productId: product.id, quantity: 1, unitPrice: 250 }],
      date: new Date().toISOString(),
      partyId: client.id,
      reservationId,
      paymentMethod: "carte",
      deliveryStatus: "non_requise",
    });
    expect((await db.reservations.get(reservationId))?.status).toBe("converted");
    await voidSale(saleId);
    expect((await db.reservations.get(reservationId))?.status).toBe("active");
    expect((await db.products.get(product.id))?.status).toBe("reserve");
  });
});

const closedAgo = (n: number) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, 12).toISOString();
};
const sameLocalDay = (iso: string, ref: Date) => new Date(iso).toDateString() === ref.toDateString();

describe("journees cloturees", () => {
  const sell = (date: string) =>
    saveSale({
      lines: [{ productId: chair.id, quantity: 1, unitPrice: 80 }],
      date,
      paymentMethod: "especes",
      deliveryStatus: "non_requise",
    });

  it("enregistre aujourd'hui une vente datee d'une journee cloturee", async () => {
    await saveSettings({ closeDays: true });
    const id = await sell(closedAgo(20));
    const sale = await db.sales.get(id);
    expect(sameLocalDay(sale!.date, new Date())).toBe(true);
    const lines = await db.movements.where("saleId").equals(id).toArray();
    expect(lines.every((line) => line.date === sale!.date)).toBe(true);
  });

  it("garde la date d'une vente des 7 derniers jours", async () => {
    await saveSettings({ closeDays: true });
    const date = closedAgo(3);
    expect((await db.sales.get(await sell(date)))?.date).toBe(date);
  });

  it("garde la date quand la cloture est desactivee", async () => {
    const date = closedAgo(20);
    expect((await db.sales.get(await sell(date)))?.date).toBe(date);
  });

  describe("TVA par article", () => {
    const sell = (productId: string, reservationId?: string) =>
      saveSale({
        lines: [{ productId, quantity: 1, unitPrice: 110 }],
        date: new Date().toISOString(),
        partyId: client.id,
        reservationId,
        paymentMethod: "carte",
        deliveryStatus: "non_requise",
      });

    it("fige le taux et le régime de chaque article", async () => {
      await saveSettings({ vatRate: 20, vatMarginScheme: true });
      await db.products.update(product.id, { vatScheme: "normale", vatRate: 10 });
      const saleId = await saveSale({
        lines: [
          { productId: product.id, quantity: 1, unitPrice: 110 },
          { productId: chair.id, quantity: 1, unitPrice: 80 },
        ],
        date: new Date().toISOString(),
        partyId: client.id,
        paymentMethod: "carte",
        deliveryStatus: "a_planifier",
        deliveryFee: 12,
      });
      const lines = await db.movements.where("saleId").equals(saleId).toArray();
      expect(lines.find((line) => line.productId === product.id)).toMatchObject({
        vatRate: 10,
        vatScheme: "normale",
        purchaseVatRecoverable: true,
      });
      expect(lines.find((line) => line.productId === chair.id)).toMatchObject({ vatRate: 20, vatScheme: "marge" });
      expect(lines.find((line) => line.productId === chair.id)?.purchaseVatRecoverable).toBeUndefined();
      expect((await db.sales.get(saleId))?.deliveryVatRate).toBe(20);
      await db.products.update(product.id, { vatRate: 5.5 });
      expect((await db.movements.where("saleId").equals(saleId).toArray()).find((line) => line.productId === product.id)?.vatRate).toBe(10);
    });

    it("ignore le taux de l'article pour une pièce en dépôt-vente", async () => {
      await saveSettings({ vatRate: 20, vatMarginScheme: true });
      await db.products.update(product.id, {
        vatScheme: "normale",
        vatRate: 10,
        consignment: { partyId: "d1", depositId: "dep1", commissionPercent: 30 },
      });
      const saleId = await sell(product.id);
      const [line] = await db.movements.where("saleId").equals(saleId).toArray();
      expect(line).toMatchObject({ vatRate: 20, vatScheme: "marge" });
    });

    it("lit le taux au moment où la réservation devient une vente", async () => {
      const future = new Date();
      future.setDate(future.getDate() + 7);
      const reservationId = await saveReservation({
        productId: product.id,
        partyId: client.id,
        quantity: 1,
        expiresAt: future.toISOString(),
        deposit: 0,
        depositPaymentMethod: "especes",
      });
      await db.products.update(product.id, { vatScheme: "normale", vatRate: 10 });
      const saleId = await sell(product.id, reservationId);
      const [line] = await db.movements.where("saleId").equals(saleId).toArray();
      expect(line).toMatchObject({ vatRate: 10, vatScheme: "normale" });
    });
  });

  describe("paiement avec plusieurs moyens", () => {
    const base = {
      lines: [
        { productId: product.id, quantity: 1, unitPrice: 300 },
        { productId: chair.id, quantity: 1, unitPrice: 200 },
      ],
      date: new Date().toISOString(),
      partyId: client.id,
      paymentMethod: "non_renseigne" as const,
      deliveryStatus: "a_planifier" as const,
      deliveryFee: 12,
    };

    it("enregistre les parts, la dernière prenant le reste", async () => {
      const saleId = await saveSale({ ...base, payments: [{ method: "especes", amountCents: 20_000 }, { method: "carte" }] });
      expect(await db.sales.get(saleId)).toMatchObject({
        payments: [
          { method: "especes", amountCents: 20_000 },
          { method: "carte", amountCents: 31_200 },
        ],
        paymentMethod: "carte",
        paymentReference: "",
      });
    });

    it("ne répartit que le reste après l'acompte", async () => {
      const future = new Date();
      future.setDate(future.getDate() + 7);
      const reservationId = await saveReservation({
        productId: product.id,
        partyId: client.id,
        quantity: 1,
        expiresAt: future.toISOString(),
        deposit: 50,
        depositPaymentMethod: "especes",
      });
      const saleId = await saveSale({
        ...base,
        reservationId,
        payments: [{ method: "especes", amountCents: 20_000 }, { method: "carte" }],
      });
      expect((await db.sales.get(saleId))?.payments?.[1].amountCents).toBe(26_200);
    });

    it("refuse des montants trop élevés sans rien enregistrer", async () => {
      await expect(saveSale({ ...base, payments: [{ method: "especes", amountCents: 60_000 }, { method: "carte" }] })).rejects.toThrow(
        "dépassent",
      );
      expect(await db.sales.count()).toBe(0);
      expect(await db.movements.count()).toBe(0);
    });

    it("compte la livraison TTC dans une boutique aux prix HT", async () => {
      await saveSettings({ pricesAreTtc: 0, vatRate: 20 });
      const saleId = await saveSale({
        ...base,
        lines: [{ productId: product.id, quantity: 1, unitPrice: 100 }],
        deliveryFee: 10,
        payments: [{ method: "especes", amountCents: 2_000 }, { method: "carte" }],
      });
      // 100 HT + 10 HT of delivery = 132 TTC.
      expect((await db.sales.get(saleId))?.payments?.[1].amountCents).toBe(11_200);
    });

    it("répartit le TTC figé d'un article à son propre taux dans une boutique aux prix HT", async () => {
      await saveSettings({ pricesAreTtc: 0, vatRate: 20 });
      await db.products.update(product.id, { vatScheme: "normale", vatRate: 10 });
      const saleId = await saveSale({
        ...base,
        lines: [
          { productId: product.id, quantity: 1, unitPrice: 100 },
          { productId: chair.id, quantity: 1, unitPrice: 100 },
        ],
        deliveryFee: 10,
        payments: [{ method: "especes", amountCents: 4_200 }, { method: "carte" }],
      });
      // 100 HT at 10 % + 100 HT at 20 % + 10 HT of delivery at the shop's 20 % = 110 + 120 + 12.
      expect((await db.sales.get(saleId))?.payments?.[1].amountCents).toBe(20_000);
    });

    describe("pièce en dépôt-vente vendue après un acompte", () => {
      /** Consigned table reserved with a 50 € deposit, then sold 300 € paid in cash and card. */
      async function sellConsigned() {
        await db.products.update(product.id, { consignment: { partyId: "d1", depositId: "dep1", commissionPercent: 30 } });
        const future = new Date();
        future.setDate(future.getDate() + 7);
        const reservationId = await saveReservation({
          productId: product.id,
          partyId: client.id,
          quantity: 1,
          expiresAt: future.toISOString(),
          deposit: 50,
          depositPaymentMethod: "especes",
        });
        return saveSale({
          ...base,
          lines: [{ productId: product.id, quantity: 1, unitPrice: 300 }],
          deliveryFee: 0,
          reservationId,
          payments: [{ method: "especes", amountCents: 10_000 }, { method: "carte" }],
        });
      }

      /** Receipts book built from the database, and the amount the sale books without its split. */
      async function books(saleId: string) {
        const data = {
          sales: await db.sales.toArray(),
          movements: await db.movements.toArray(),
          reservations: await db.reservations.toArray(),
          products: await db.products.toArray(),
        };
        const single = buildReceiptsBook({
          ...data,
          sales: data.sales.map((sale) => (sale.id === saleId ? { ...sale, payments: undefined } : sale)),
        });
        return { book: buildReceiptsBook(data), single };
      }

      it("partage le reste au comptoir et inscrit la seule part de la boutique", async () => {
        const saleId = await sellConsigned();
        expect((await db.sales.get(saleId))?.payments).toEqual([
          { method: "especes", amountCents: 10_000 },
          { method: "carte", amountCents: 15_000 },
        ]);
        const { book, single } = await books(saleId);
        const parts = book.filter((line) => line.kind === "vente");
        const shopPart = single.find((line) => line.id === `vente:${saleId}`)?.amountCents;
        expect(parts.map((line) => line.payment)).toEqual(["especes", "carte"]);
        expect(parts.reduce((sum, line) => sum + line.amountCents, 0)).toBe(shopPart);
        // The deposit stays its own line, booked when it was paid.
        expect(book.filter((line) => line.kind === "acompte").map((line) => line.amountCents)).toEqual([5_000]);
      });

      it("annule chaque moyen pour le montant inscrit", async () => {
        const saleId = await sellConsigned();
        await voidSale(saleId);
        const { book, single } = await books(saleId);
        const voids = book.filter((line) => line.kind === "annulation");
        const sold = book.filter((line) => line.kind === "vente");
        expect(voids.map((line) => line.payment)).toEqual(["especes", "carte"]);
        expect(voids.map((line) => line.amountCents)).toEqual(sold.map((line) => -line.amountCents));
        expect(voids.reduce((sum, line) => sum + line.amountCents, 0)).toBe(
          single.find((line) => line.id === `annulation:${saleId}`)?.amountCents,
        );
      });
    });

    it("ne change rien à une vente payée d'un seul moyen", async () => {
      const saleId = await saveSale({ ...base, paymentMethod: "carte" });
      const sale = await db.sales.get(saleId);
      expect(sale?.paymentMethod).toBe("carte");
      expect(sale?.payments).toBeUndefined();
    });
  });

  describe("imports web idempotents", () => {
    it("n'importe pas deux fois le même externalOrderId", async () => {
      const input = {
        externalOrderId: "web-ord-1",
        lines: [{ productId: product.id, quantity: 1, unitPrice: 250 }],
        date: "2026-10-22T12:00:00.000Z",
        customer: { name: "Camille Martin", email: "camille@exemple.fr", phone: "0600000000", address: "12 rue des Lilas" },
        paymentMethod: "carte" as const,
        deliveryStatus: "a_planifier" as const,
      };
      const firstId = await saveSale(input);
      const secondId = await saveSale(input);
      expect(secondId).toBe(firstId);
      expect(await db.sales.count()).toBe(1);
      expect(await db.movements.count()).toBe(1);
    });

    it("évite de fusionner deux homonymes ayant des emails différents et fige les coordonnées de la commande", async () => {
      await db.parties.add({
        id: "c-old",
        kind: "client",
        name: "Marie Martin",
        nameNormalized: "marie martin",
        phone: "0611111111",
        email: "old@exemple.fr",
        address: "Ancienne adresse",
        note: "",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      });
      const saleId = await saveSale({
        externalOrderId: "web-ord-2",
        lines: [{ productId: product.id, quantity: 1, unitPrice: 250 }],
        date: "2026-10-22T12:00:00.000Z",
        customer: { name: "Marie Martin", email: "new@exemple.fr", phone: "0622222222", address: "Nouvelle adresse" },
        paymentMethod: "carte",
        deliveryStatus: "non_requise",
      });
      const sale = await db.sales.get(saleId);
      expect(sale?.partyId).not.toBe("c-old");
      expect(sale).toMatchObject({
        customerName: "Marie Martin",
        customerEmail: "new@exemple.fr",
        customerPhone: "0622222222",
        customerAddress: "Nouvelle adresse",
      });

      const saleId2 = await saveSale({
        externalOrderId: "web-ord-3",
        lines: [{ productId: chair.id, quantity: 1, unitPrice: 80 }],
        date: "2026-10-23T12:00:00.000Z",
        customer: { name: "M. Martin", email: "OLD@exemple.fr", phone: "0699999999", address: "Adresse commande" },
        paymentMethod: "carte",
        deliveryStatus: "non_requise",
      });
      const sale2 = await db.sales.get(saleId2);
      expect(sale2?.partyId).toBe("c-old");
      // Sale receipt freezes the contact details entered on the web order, not the older party card.
      expect(sale2).toMatchObject({
        customerEmail: "OLD@exemple.fr",
        customerPhone: "0699999999",
        customerAddress: "Adresse commande",
      });
      // Existing non-empty party fields are never overwritten.
      expect(await db.parties.get("c-old")).toMatchObject({
        phone: "0611111111",
        address: "Ancienne adresse",
      });
    });

    it("force pricesAreTtc: 1 dans une boutique saisie en HT", async () => {
      await saveSettings({ pricesAreTtc: 0, vatRate: 20 });
      const saleId = await saveSale({
        externalOrderId: "web-ord-ht",
        pricesAreTtcOverride: 1,
        lines: [{ productId: product.id, quantity: 1, unitPrice: 120 }],
        date: "2026-10-22T12:00:00.000Z",
        customer: { name: "Lucie", email: "lucie@exemple.fr" },
        paymentMethod: "carte",
        deliveryStatus: "a_planifier",
        deliveryFee: 10,
      });
      const move = (await db.movements.where("saleId").equals(saleId).toArray())[0];
      expect(move?.pricesAreTtc).toBe(1);
      expect(move?.unitPriceCents).toBe(12_000);
      const book = buildReceiptsBook({
        sales: await db.sales.toArray(),
        movements: await db.movements.toArray(),
        reservations: await db.reservations.toArray(),
        products: await db.products.toArray(),
      });
      expect(book.reduce((sum, line) => sum + line.amountCents, 0)).toBe(13_000);
    });

    it("refuse un import web sur un article en restauration", async () => {
      await db.products.update(product.id, { status: "restauration" });
      await expect(
        saveSale({
          externalOrderId: "web-ord-rest",
          lines: [{ productId: product.id, quantity: 1, unitPrice: 250 }],
          date: "2026-10-22T12:00:00.000Z",
          customer: { name: "Camille" },
          paymentMethod: "carte",
          deliveryStatus: "non_requise",
        }),
      ).rejects.toThrow("restauration");
      expect(await db.sales.count()).toBe(0);
    });
  });
});
