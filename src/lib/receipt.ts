import { PAYMENT_LABEL } from "@/lib/categories";
import type { DeliveryStatus, Movement, PaymentMethod, Settings, VatScheme } from "@/lib/types";
import { lineScheme, splitMovementMoney } from "@/lib/vat";

/** Legal mention printed by businesses under the VAT franchise (micro-entrepreneurs). */
export const VAT_EXEMPT_MENTION = "TVA non applicable, article 293 B du Code général des impôts.";

/**
 * Mention required on the sale slip of a shop under the margin scheme for
 * second-hand goods (art. 297 A and 242 nonies A, annexe II, of the CGI).
 * Under that scheme the VAT must not appear on the document.
 */
export const MARGIN_SCHEME_MENTION = "Régime particulier – Biens d'occasion (TVA sur la marge, article 297 A du CGI).";

/** Printed when the slip holds a piece sold on behalf of a depositor (dépôt-vente). */
export const CONSIGNMENT_MENTION = "Les articles marqués « dépôt-vente » sont vendus pour le compte de leur déposant.";

export const DELIVERY_LABEL: Record<DeliveryStatus, string> = {
  non_requise: "retrait en boutique",
  a_planifier: "à planifier",
  planifiee: "planifiée",
  livree: "livrée",
  annulee: "annulée",
};

/** "Espèces", "Carte bancaire"… or "non renseigné" for a payment left empty. */
export function paymentLabel(method: PaymentMethod | undefined): string {
  return (method && PAYMENT_LABEL[method]) || "non renseigné";
}

/**
 * Notes printed at the bottom of a receipt.
 * - VAT franchise (setting `vatExempt`, or every line sold at 0 %): legal
 *   mention, no VAT breakdown;
 * - margin scheme (at least one line read as "marge"): legal mention; no VAT
 *   breakdown when every line is under it, since showing VAT on a
 *   second-hand sale under this scheme is not allowed;
 * - otherwise the usual TTC note with the HT / VAT / TTC totals.
 */
export function receiptNotes(
  settings: Partial<Pick<Settings, "vatExempt" | "vatMarginScheme" | "receiptFooter" | "vatRate">> | undefined,
  lines: { vatRate?: number; pricesAreTtc?: 0 | 1; consignmentCommissionCents?: number; vatScheme?: VatScheme }[],
) {
  // Lines all at 0 % meant a franchise shop before per-article VAT. A line sold
  // at 0 % by its own choice in a shop that charges VAT is not a franchise.
  const allZero =
    lines.length > 0 &&
    lines.every((line) => Number(line.vatRate ?? 20) === 0) &&
    (lines.every((line) => !line.vatScheme) || Number(settings?.vatRate) === 0);
  const vatExempt = Boolean(settings?.vatExempt) || allZero;
  const schemes = lines.map((line) => lineScheme(line, settings));
  // No line yet (empty slip): the shop setting decides, as before per-article VAT.
  const marginScheme = !vatExempt && (lines.length ? schemes.includes("marge") : Boolean(settings?.vatMarginScheme));
  const allMargin = marginScheme && schemes.every((scheme) => scheme === "marge");
  const notes: string[] = [];
  if (vatExempt) notes.push(VAT_EXEMPT_MENTION);
  else if (marginScheme) notes.push(MARGIN_SCHEME_MENTION, "Les prix indiqués sont TTC.");
  else if (lines.some((line) => line.pricesAreTtc === 0)) notes.push("Les prix ont été saisis hors taxes ; le total TTC inclut la TVA.");
  else notes.push("Les prix indiqués sont TTC.");
  if (lines.some((line) => typeof line.consignmentCommissionCents === "number")) notes.push(CONSIGNMENT_MENTION);
  const footer = (settings?.receiptFooter ?? "").trim();
  // No HT / VAT lines on the slip under the franchise, or when every line is under the margin scheme.
  const hideVat = vatExempt || allMargin;
  return { vatExempt, marginScheme, hideVat, notes, footer };
}

const cents = (value: number) => Math.round(value * 100) / 100;

/**
 * Totals of a sale slip. VAT is listed per rate and only for the lines under
 * normal VAT (and the delivery, a service): a margin-scheme line never shows
 * VAT. On a mixed slip the HT total is left out, since the margin lines have
 * no HT to show.
 */
export function receiptTotals(
  settings: Partial<Pick<Settings, "vatExempt" | "vatMarginScheme" | "vatRate">> | undefined,
  lines: Movement[],
  delivery: { ht: number; vat: number; ttc: number; rate: number },
): {
  ttc: number;
  ht: number | null;
  byRate: { rate: number; vat: number }[];
  mixed: boolean;
  hideVat: boolean;
  /** Print each normal-VAT line's rate under its name (mixed slip, or several rates). */
  lineRates: boolean;
} {
  const notes = receiptNotes(settings, lines);
  const deliveryHasVat = !notes.vatExempt && delivery.ttc > 0 && delivery.vat > 0;
  let ttc = delivery.ttc;
  let ht = delivery.ht;
  const vatByRate = new Map<number, number>();
  if (delivery.ttc && !notes.vatExempt) vatByRate.set(delivery.rate, delivery.vat);
  let hasMargin = false;
  let hasNormal = false;
  const lineRateSet = new Set<number>();
  for (const line of lines) {
    const parts = splitMovementMoney(line);
    ttc += parts.ttc;
    ht += parts.ht;
    if (lineScheme(line, settings) === "marge") {
      hasMargin = true;
      continue;
    }
    hasNormal = true;
    lineRateSet.add(parts.rate);
    vatByRate.set(parts.rate, (vatByRate.get(parts.rate) ?? 0) + parts.vat);
  }
  // A margin-scheme slip with taxable delivery still carries normal VAT on delivery.
  const hideVat = notes.hideVat && !deliveryHasVat;
  const mixed = hasMargin && (hasNormal || deliveryHasVat);
  ttc = cents(ttc);
  ht = cents(ht);
  const byRate = hideVat
    ? []
    : [...vatByRate.entries()].sort((a, b) => b[0] - a[0]).map(([rate, vat]) => ({ rate, vat: cents(vat) }));
  // One rate, no margin line: VAT = TTC − HT, exactly as the slip printed it before.
  if (!mixed && byRate.length === 1) byRate[0].vat = cents(ttc - ht);
  const hasDifferentDeliveryRate = deliveryHasVat && lineRateSet.size > 0 && !lineRateSet.has(delivery.rate);
  const lineRates = !hideVat && (mixed || lineRateSet.size > 1 || hasDifferentDeliveryRate);
  return { ttc, ht: hideVat || mixed ? null : ht, byRate, mixed, hideVat, lineRates };
}
