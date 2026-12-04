import { PAYMENT_LABEL } from "@/lib/categories";
import { money } from "@/lib/format";
import type { PaymentMethod, SalePayment } from "@/lib/types";

/**
 * A sale paid with several methods the same day (e.g. part cash, part card).
 * The parts cover what the customer pays at the counter: lines TTC + delivery
 * − reservation deposit. Single-method sales carry no parts at all.
 */

/** Methods a part may use: "non renseigné" makes no sense for a part. */
const PART_METHODS = new Set<unknown>(["especes", "carte", "virement", "cheque", "autre"]);
const MIN_PARTS = 2;
const MAX_PARTS = 10;
const MAX_REFERENCE = 200;

/** A part as typed in the sale form: the last one's amount is computed. */
export type PaymentPartInput = { method: PaymentMethod; amountCents?: number; reference?: string };

/**
 * Checked parts of a sale. The last part takes the rest of `dueCents`, so the
 * parts always add up exactly to what is collected (no cent lost to rounding).
 */
export function resolvePayments(parts: PaymentPartInput[], dueCents: number): SalePayment[] {
  if (!(dueCents > 0)) throw new Error("Il n'y a rien à encaisser : un seul moyen suffit.");
  if (parts.length < MIN_PARTS || parts.length > MAX_PARTS) throw new Error("Indiquez de 2 à 10 moyens de paiement.");
  if (parts.some((part) => !PART_METHODS.has(part.method))) throw new Error("Choisissez le moyen de chaque paiement.");
  const typed = parts.slice(0, -1);
  if (typed.some((part) => !Number.isSafeInteger(part.amountCents) || part.amountCents! <= 0)) {
    throw new Error("Chaque montant doit être supérieur à zéro.");
  }
  const rest = dueCents - typed.reduce((sum, part) => sum + part.amountCents!, 0);
  if (rest <= 0) throw new Error("Les montants dépassent le total à encaisser.");
  return parts.map((part, index) => {
    const reference = (part.reference ?? "").trim().slice(0, MAX_REFERENCE);
    const amountCents = index === parts.length - 1 ? rest : part.amountCents!;
    return reference ? { method: part.method, amountCents, reference } : { method: part.method, amountCents };
  });
}

/** Method of the largest part (the first on a tie): kept in `Sale.paymentMethod` for older readers. */
export function mainMethod(payments: SalePayment[]): PaymentMethod {
  return payments.reduce((best, part) => (part.amountCents > best.amountCents ? part : best)).method;
}

/** "Espèces 200,00 € · Carte bancaire 300,00 €", with a cheque or transfer reference in parentheses. */
export function paymentsText(payments: SalePayment[], separator = " · "): string {
  return payments
    .map((part) => {
      const label = `${PAYMENT_LABEL[part.method] || part.method} ${money(part.amountCents / 100)}`;
      return part.reference ? `${label} (${part.reference})` : label;
    })
    .join(separator);
}

/**
 * Splits an amount in proportion to the parts (rounded), the last share taking
 * the remainder so the sum is exact. The receipts book records the shop's part
 * only (a consigned piece counts for its commission), which can differ from
 * what the customer paid.
 */
export function bookShares(amountCents: number, payments: SalePayment[]): number[] {
  const total = payments.reduce((sum, part) => sum + part.amountCents, 0);
  const shares = payments.map((part) => (total ? Math.round((amountCents * part.amountCents) / total) : 0));
  shares[shares.length - 1] = amountCents - shares.slice(0, -1).reduce((sum, share) => sum + share, 0);
  return shares;
}

/** Whether `payments` read from a backup is acceptable (absent, or 2 to 10 valid parts). */
export function validStoredPayments(value: unknown): boolean {
  if (value === undefined) return true;
  if (!Array.isArray(value) || value.length < MIN_PARTS || value.length > MAX_PARTS) return false;
  return value.every(
    (part) =>
      typeof part === "object" &&
      part !== null &&
      PART_METHODS.has(part.method) &&
      Number.isSafeInteger(part.amountCents) &&
      part.amountCents > 0 &&
      (part.reference === undefined || (typeof part.reference === "string" && part.reference.length <= MAX_REFERENCE)),
  );
}
