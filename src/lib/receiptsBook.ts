import { shopMoney } from "@/lib/consignment";
import { bookShares } from "@/lib/payments";
import { deliveryOf } from "@/lib/settlement";
import type { Movement, PaymentMethod, Product, Reservation, Sale } from "@/lib/types";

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
  /**
   * "vente:<saleId|movementId>", "acompte:<reservationId>" or "annulation:<saleId|movementId>";
   * a sale paid with several methods has one "vente:<saleId>:<n>" line per method.
   */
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

function cut(text: string, max = MAX_LABEL): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function ttcCents(move: Movement): number {
  // A consigned piece is a receipt of its commission only.
  return Math.round(shopMoney(move).ttc * 100);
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
    const amountCents = goods + delivery - (sale.depositCents ?? 0);
    const base = {
      date: sale.date,
      receiptNumber: sale.receiptNumber,
      customer: sale.customerName,
      label: cut(`Vente – ${moves.map(nameOf).join(", ")}`),
      amountCents,
      payment: sale.paymentMethod,
    };
    if (!sale.payments?.length) {
      addSale(sale.id, base, sale.voidedAt);
      continue;
    }
    // Paid with several methods: one line per method, so the totals per method
    // stay right. The shop's part (a consigned piece counts for its commission)
    // is shared in proportion to what the customer paid with each method.
    const shares = bookShares(amountCents, sale.payments);
    const count = sale.payments.length;
    sale.payments.forEach((part, index) => {
      const suffix = ` (${index + 1}/${count})`;
      addSale(
        `${sale.id}:${index + 1}`,
        {
          ...base,
          label: cut(`Vente – ${moves.map(nameOf).join(", ")}`, MAX_LABEL - suffix.length) + suffix,
          amountCents: shares[index],
          payment: part.method,
        },
        sale.voidedAt,
      );
    });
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
      a.date.localeCompare(b.date) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || compareIds(a.id, b.id),
  );
}

/** Part number of a line of a sale paid with several methods (`vente:<saleId>:<n>`), 0 otherwise. */
function partOf(id: string): number {
  const match = /^(vente|annulation):[^:]+:(\d+)$/.exec(id);
  return match ? Number(match[2]) : 0;
}

/**
 * Same order as a plain text compare for every line without a part, so the
 * first and last lines of frozen days never change; the parts of one sale
 * compare by number, otherwise part 10 would come between parts 1 and 2.
 */
function compareIds(a: string, b: string): number {
  const partA = partOf(a);
  const partB = partOf(b);
  if (partA && partB) {
    const baseA = a.slice(0, a.lastIndexOf(":"));
    const baseB = b.slice(0, b.lastIndexOf(":"));
    if (baseA === baseB) return partA - partB;
  }
  return a.localeCompare(b);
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
