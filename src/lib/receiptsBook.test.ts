import { describe, expect, it } from "vitest";
import { bookTotals, buildReceiptsBook, localDay } from "@/lib/receiptsBook";
import type { Movement, Product, Reservation, Sale } from "@/lib/types";

const at = (day: string, time = "12:00:00") => new Date(`${day}T${time}`).toISOString();

function sale(id: string, extra: Partial<Sale> = {}): Sale {
  return {
    id,
    receiptNumber: `INV-2026-${id}`,
    date: at("2026-03-05"),
    customerName: "Mme Martin",
    customerAddress: "",
    customerPhone: "",
    customerEmail: "",
    paymentMethod: "especes",
    paymentReference: "",
    deliveryStatus: "non_requise",
    deliveryAddress: "",
    deliveryFeeCents: 0,
    deliveryNote: "",
    businessName: "",
    businessOwnerName: "",
    businessAddress: "",
    businessPhone: "",
    businessSiret: "",
    note: "",
    status: "active",
    createdAt: at("2026-03-05"),
    updatedAt: at("2026-03-05"),
    ...extra,
  };
}

function line(id: string, cents: number, extra: Partial<Movement> = {}): Movement {
  return {
    id,
    productId: `p-${id}`,
    type: "sortie",
    reason: "vente",
    quantity: 1,
    unitPrice: cents / 100,
    unitPriceCents: cents,
    vatRate: 20,
    pricesAreTtc: 1,
    productName: `Meuble ${id}`,
    date: at("2026-03-05"),
    party: "",
    note: "",
    createdAt: at("2026-03-05"),
    ...extra,
  };
}

const none = { sales: [] as Sale[], movements: [] as Movement[], reservations: [] as Reservation[], products: [] as Product[] };

describe("livre des recettes", () => {
  it("compte une vente avec livraison au jour de la vente", () => {
    const book = buildReceiptsBook({
      ...none,
      sales: [sale("1", { deliveryFeeCents: 2000 })],
      movements: [line("a", 10000, { saleId: "1" }), line("b", 5000, { saleId: "1" })],
    });
    expect(book).toHaveLength(1);
    expect(book[0]).toMatchObject({ kind: "vente", amountCents: 17000, payment: "especes", day: "2026-03-05" });
    expect(book[0].label).toContain("Meuble a");
  });

  it("compte l'acompte le jour de la reservation et le solde le jour de la vente", () => {
    const reservation = {
      id: "r1",
      productId: "p-a",
      partyId: "c1",
      quantity: 1,
      reservedAt: at("2026-03-01"),
      expiresAt: at("2026-04-01"),
      depositCents: 5000,
      depositPaymentMethod: "carte",
      depositReference: "",
      status: "converted",
      note: "",
      convertedSaleId: "1",
      createdAt: at("2026-03-01"),
      updatedAt: at("2026-03-05"),
    } as Reservation;
    const book = buildReceiptsBook({
      ...none,
      sales: [sale("1", { depositCents: 5000 })],
      movements: [line("a", 20000, { saleId: "1" })],
      reservations: [reservation],
      products: [{ id: "p-a", name: "Armoire" } as Product],
    });
    expect(book.map((item) => [item.kind, item.amountCents, item.payment, item.day])).toEqual([
      ["acompte", 5000, "carte", "2026-03-01"],
      ["vente", 15000, "especes", "2026-03-05"],
    ]);
    expect(book[0].label).toBe("Acompte réservation – Armoire");
  });

  it("garde la vente annulee et ajoute une annulation le jour de l'annulation", () => {
    const book = buildReceiptsBook({
      ...none,
      sales: [sale("1", { status: "voided", voidedAt: at("2026-03-20"), deliveryFeeCents: 1000 })],
      movements: [line("a", 10000, { saleId: "1", voidedAt: at("2026-03-20") })],
    });
    expect(book.map((item) => [item.kind, item.amountCents, item.day])).toEqual([
      ["vente", 11000, "2026-03-05"],
      ["annulation", -11000, "2026-03-20"],
    ]);
    expect(book[1].label).toBe("Annulation du bon INV-2026-1");
  });

  it("une correction donne une annulation et une nouvelle vente", () => {
    const book = buildReceiptsBook({
      ...none,
      movements: [
        line("A", 8000, { receiptNumber: "INV-2026-0007", voidedAt: at("2026-03-06", "09:00:00") }),
        line("B", 9000, { receiptNumber: "INV-2026-0008", reversalOfId: "A", date: at("2026-03-06"), createdAt: at("2026-03-06") }),
      ],
    });
    expect(book.map((item) => [item.kind, item.id, item.amountCents])).toEqual([
      ["vente", "vente:A", 8000],
      ["annulation", "annulation:A", -8000],
      ["vente", "vente:B", 9000],
    ]);
    expect(book[2].payment).toBe("non_renseigne");
  });

  it("garde l'acompte d'une reservation annulee", () => {
    const book = buildReceiptsBook({
      ...none,
      reservations: [
        { id: "r", productId: "p", depositCents: 3000, depositPaymentMethod: "cheque", status: "cancelled", createdAt: at("2026-03-02") } as Reservation,
        { id: "r0", productId: "p", depositCents: 0, depositPaymentMethod: "especes", status: "active", createdAt: at("2026-03-02") } as Reservation,
      ],
    });
    expect(book.map((item) => [item.kind, item.amountCents])).toEqual([["acompte", 3000]]);
  });

  it("ignore les achats et les sorties qui ne sont pas des ventes", () => {
    const book = buildReceiptsBook({
      ...none,
      movements: [line("x", 5000, { type: "entree", reason: "achat" }), line("y", 5000, { reason: "perte" })],
    });
    expect(book).toEqual([]);
  });

  it("additionne les lignes par mode de paiement", () => {
    const book = buildReceiptsBook({
      ...none,
      sales: [sale("1"), sale("2", { paymentMethod: "carte" }), sale("3", { status: "voided", voidedAt: at("2026-03-06") })],
      movements: [line("a", 1000, { saleId: "1" }), line("b", 2000, { saleId: "2" }), line("c", 4000, { saleId: "3" })],
    });
    expect(bookTotals(book)).toEqual({ count: 4, totalCents: 3000, byPayment: { especes: 1000, carte: 2000 } });
  });

  it("donne la date locale du jour", () => {
    expect(localDay(at("2026-03-05", "23:30:00"))).toBe("2026-03-05");
  });

  describe("vente payée avec plusieurs moyens", () => {
    const payments = [
      { method: "especes" as const, amountCents: 20_000 },
      { method: "carte" as const, amountCents: 30_000 },
    ];

    it("donne une ligne par moyen", () => {
      const book = buildReceiptsBook({
        ...none,
        sales: [sale("1", { payments, paymentMethod: "carte" })],
        movements: [line("a", 50_000, { saleId: "1" })],
      });
      expect(book.map((item) => [item.id, item.payment, item.amountCents])).toEqual([
        ["vente:1:1", "especes", 20_000],
        ["vente:1:2", "carte", 30_000],
      ]);
      expect(book[0].label.endsWith("(1/2)")).toBe(true);
      expect(book[1].label.endsWith("(2/2)")).toBe(true);
      expect(bookTotals(book).byPayment).toMatchObject({ especes: 20_000, carte: 30_000 });
    });

    it("garde l'ordre des moyens au-delà de neuf", () => {
      const ten = Array.from({ length: 10 }, () => ({ method: "especes" as const, amountCents: 1_000 }));
      const book = buildReceiptsBook({
        ...none,
        sales: [sale("1", { payments: ten, paymentMethod: "especes" })],
        movements: [line("a", 10_000, { saleId: "1" })],
      });
      expect(book.map((item) => item.id)).toEqual(Array.from({ length: 10 }, (_, index) => `vente:1:${index + 1}`));
    });

    it("annule chaque moyen", () => {
      const book = buildReceiptsBook({
        ...none,
        sales: [sale("1", { payments, status: "voided", voidedAt: at("2026-03-20") })],
        movements: [line("a", 50_000, { saleId: "1", voidedAt: at("2026-03-20") })],
      });
      expect(book.filter((item) => item.kind === "annulation").map((item) => [item.payment, item.amountCents])).toEqual([
        ["especes", -20_000],
        ["carte", -30_000],
      ]);
    });

    it("répartit la seule commission d'une pièce en dépôt-vente", () => {
      const book = buildReceiptsBook({
        ...none,
        sales: [sale("1", { payments })],
        movements: [line("a", 50_000, { saleId: "1", consignmentCommissionCents: 15_000 })],
      });
      expect(book.map((item) => item.amountCents)).toEqual([6_000, 9_000]);
    });

    it("garde une seule ligne pour une vente à un seul moyen", () => {
      const book = buildReceiptsBook({ ...none, sales: [sale("1")], movements: [line("a", 50_000, { saleId: "1" })] });
      expect(book.map((item) => item.id)).toEqual(["vente:1"]);
    });
  });
});
