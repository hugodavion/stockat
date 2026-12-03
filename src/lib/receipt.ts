import { PAYMENT_LABEL } from "@/lib/categories";
import type { DeliveryStatus, PaymentMethod, Settings } from "@/lib/types";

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
 * - margin scheme (`vatMarginScheme`): legal mention, no VAT breakdown either,
 *   since showing VAT on a second-hand sale under this scheme is not allowed;
 * - otherwise the usual TTC note with the HT / VAT / TTC totals.
 */
export function receiptNotes(
  settings: Pick<Settings, "vatExempt" | "vatMarginScheme" | "receiptFooter"> | undefined,
  lines: { vatRate?: number; pricesAreTtc?: 0 | 1; consignmentCommissionCents?: number }[],
) {
  const allZero = lines.length > 0 && lines.every((line) => Number(line.vatRate ?? 20) === 0);
  const vatExempt = Boolean(settings?.vatExempt) || allZero;
  const marginScheme = !vatExempt && Boolean(settings?.vatMarginScheme);
  const notes: string[] = [];
  if (vatExempt) notes.push(VAT_EXEMPT_MENTION);
  else if (marginScheme) notes.push(MARGIN_SCHEME_MENTION, "Les prix indiqués sont TTC.");
  else if (lines.some((line) => line.pricesAreTtc === 0)) notes.push("Les prix ont été saisis hors taxes ; le total TTC inclut la TVA.");
  else notes.push("Les prix indiqués sont TTC.");
  if (lines.some((line) => typeof line.consignmentCommissionCents === "number")) notes.push(CONSIGNMENT_MENTION);
  const footer = (settings?.receiptFooter ?? "").trim();
  // No HT / VAT lines on the slip in both special cases.
  const hideVat = vatExempt || marginScheme;
  return { vatExempt, marginScheme, hideVat, notes, footer };
}
