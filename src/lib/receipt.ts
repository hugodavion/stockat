import { PAYMENT_LABEL } from "@/lib/categories";
import type { DeliveryStatus, PaymentMethod, Settings } from "@/lib/types";

/** Legal mention printed by businesses under the VAT franchise (micro-entrepreneurs). */
export const VAT_EXEMPT_MENTION = "TVA non applicable, article 293 B du Code général des impôts.";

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
 * A shop under the VAT franchise (setting `vatExempt`, or every line sold at 0 %)
 * gets the legal mention and no VAT breakdown; otherwise the usual TTC note.
 */
export function receiptNotes(
  settings: Pick<Settings, "vatExempt" | "receiptFooter"> | undefined,
  lines: { vatRate?: number; pricesAreTtc?: 0 | 1 }[],
) {
  const allZero = lines.length > 0 && lines.every((line) => Number(line.vatRate ?? 20) === 0);
  const vatExempt = Boolean(settings?.vatExempt) || allZero;
  const notes: string[] = [];
  if (vatExempt) notes.push(VAT_EXEMPT_MENTION);
  else if (lines.some((line) => line.pricesAreTtc === 0)) notes.push("Les prix ont été saisis hors taxes ; le total TTC inclut la TVA.");
  else notes.push("Les prix indiqués sont TTC.");
  const footer = (settings?.receiptFooter ?? "").trim();
  return { vatExempt, notes, footer };
}
