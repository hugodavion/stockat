import { shopSale } from "@/lib/consignment";
import { deliveryOf } from "@/lib/settlement";
import type { Movement, PaymentMethod, Product, Reservation, Sale } from "@/lib/types";
import { splitMovementMoney } from "@/lib/vat";

/**
 * The receipts book ("livre des recettes") of a micro-entreprise: every amount
 * received, in order, computed from the sales, voids and reservation deposits
 * already stored. Nothing is stored for it, so it always agrees with the rest
 * of the app.
 *
 * A voided sale keeps its line: the money was received that day. The void is a
 * separate negative line on the day it was made, so a past day never changes.
 */

export type BookLineKind = "vente" | "acompte" | "annulation";

export type BookLine = {
  /** "vente:<saleId|movementId>", "acompte:<reservationId>" or "annulation:<saleId|movementId>". */
  id: string;
  kind: BookLineKind;
  date: string;
  /** Local day, AAAA-MM-JJ. */
  day: string;
  /** "" for a deposit. */
  receiptNumber: string;
  customer: string;
  label: string;
  /** Negative for a void. */
  amountCents: number;
  payment: PaymentMethod;
};

/** Same-day entries: the deposit comes first, the void last. */
const KIND_ORDER: Record<BookLineKind, number> = { acompte: 0, vente: 1, annulation: 2 };

const MAX_LABEL = 80;

/** Local date of the computer as AAAA-MM-JJ. */
export function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function cut(text: string): string {
  return text.length > MAX_LABEL ? `${text.slice(0, MAX_LABEL - 1)}…` : text;
}

function ttcCents(move: Movement): number {
  // A consigned piece is a receipt of its commission only.
  return Math.round(splitMovementMoney(shopSale(move)).ttc * 100);
}

/** One line per receipt, deposit and void, in chronological order. */
export function buildReceiptsBook(data: {
  sales: Sale[];
  movements: Movement[];
  reservations: Reservation[];
  products: Product[];
}): BookLine[] {
  const names = new Map(data.products.map((product) => [product.id, product.name]));
  const nameOf = (move: Movement) => move.productName || names.get(move.productId) || "Article";
  const bySale = new Map<string, Movement[]>();
  for (const move of data.movements) {
    if (move.saleId) bySale.set(move.saleId, [...(bySale.get(move.saleId) ?? []), move]);
  }
  const lines: BookLine[] = [];

  function addSale(key: string, base: Omit<BookLine, "id" | "kind" | "day">, voidedAt: string | undefined) {
    lines.push({ ...base, id: `vente:${key}`, kind: "vente", day: localDay(base.date) });
    if (voidedAt) {
      lines.push({
        ...base,
        id: `annulation:${key}`,
        kind: "annulation",
        date: voidedAt,
        day: localDay(voidedAt),
        label: `Annulation du bon ${base.receiptNumber}`,
        amountCents: -base.amountCents,
      });
    }
  }

  for (const sale of data.sales) {
    const moves = bySale.get(sale.id) ?? [];
    // Voided lines still count: the void is its own line. The delivery is
    // computed as if active because deliveryOf returns 0 for a voided sale.
    const goods = moves.reduce((sum, move) => sum + ttcCents(move), 0);
    const delivery = Math.round(deliveryOf({ ...sale, status: "active" }, moves[0]).ttc * 100);
    addSale(
      sale.id,
      {
        date: sale.date,
        receiptNumber: sale.receiptNumber,
        customer: sale.customerName,
        label: cut(`Vente – ${moves.map(nameOf).join(", ")}`),
        amountCents: goods + delivery - (sale.depositCents ?? 0),
        payment: sale.paymentMethod,
      },
      sale.voidedAt,
    );
  }

  // Simple sales from the movement form: no Sale record and no payment method.
  for (const move of data.movements) {
    if (move.saleId || move.type !== "sortie" || move.reason !== "vente") continue;
    addSale(
      move.id,
      {
        date: move.date,
        receiptNumber: move.receiptNumber ?? "",
        customer: move.party,
        label: cut(`Vente – ${nameOf(move)}`),
        amountCents: ttcCents(move),
        payment: "non_renseigne",
      },
      move.voidedAt,
    );
  }

  // A deposit stays a receipt even if the reservation is cancelled: no refund is recorded today.
  for (const reservation of data.reservations) {
    if (!(reservation.depositCents > 0)) continue;
    lines.push({
      id: `acompte:${reservation.id}`,
      kind: "acompte",
      date: reservation.createdAt,
      day: localDay(reservation.createdAt),
      receiptNumber: "",
      customer: "",
      label: cut(`Acompte réservation – ${names.get(reservation.productId) ?? "Article"}`),
      amountCents: reservation.depositCents,
      payment: reservation.depositPaymentMethod,
    });
  }

  return lines.sort(
    (a, b) =>
      a.date.localeCompare(b.date) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.id.localeCompare(b.id),
  );
}

/** Number of lines, total and total per payment method. */
export function bookTotals(lines: BookLine[]): {
  count: number;
  totalCents: number;
  byPayment: Partial<Record<PaymentMethod, number>>;
} {
  const byPayment: Partial<Record<PaymentMethod, number>> = {};
  let totalCents = 0;
  for (const line of lines) {
    totalCents += line.amountCents;
    byPayment[line.payment] = (byPayment[line.payment] ?? 0) + line.amountCents;
  }
  return { count: lines.length, totalCents, byPayment };
}
