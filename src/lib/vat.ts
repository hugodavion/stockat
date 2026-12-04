import { withSettings } from "@/lib/settings";
import type { Movement, Product, Settings, VatScheme } from "@/lib/types";

export function vatRateOf(settings?: Settings | null): number {
  const n = Number(settings?.vatRate);
  return Number.isFinite(n) && n >= 0 ? n : 20;
}

export function splitMoney(amount: number, settings?: Settings | null) {
  const ratePct = vatRateOf(settings);
  const rate = ratePct / 100;
  const entered = Number.isFinite(amount) ? amount : 0;
  const round = (value: number) => Math.round(value * 100) / 100;
  const ttc = round(settings?.pricesAreTtc === 0 ? entered * (1 + rate) : entered);
  const ht = round(rate === 0 ? ttc : ttc / (1 + rate));
  return { ht, vat: round(ttc - ht), ttc, rate: ratePct };
}

export function splitMovementMoney(move: Movement) {
  const ratePct = Number.isFinite(move.vatRate) ? move.vatRate ?? 20 : 20;
  const total = Number.isSafeInteger(move.unitPriceCents)
    ? ((move.unitPriceCents ?? 0) * move.quantity) / 100
    : move.unitPrice * move.quantity;
  return splitMoney(
    total,
    withSettings({
      vatRate: ratePct,
      pricesAreTtc: move.pricesAreTtc === 0 ? 0 : 1,
    }),
  );
}

/** Rates offered on the article form, French usual rates first. */
export const VAT_RATE_CHOICES = [20, 10, 5.5, 2.1, 0];

export type SchemeSettings = Pick<Settings, "vatExempt" | "vatMarginScheme"> | null | undefined;

/**
 * How a sale line is read. A franchise shop charges no VAT at all, whatever was
 * frozen; an older line without a frozen scheme follows the current setting
 * (that is how Stockat read every line before per-article VAT).
 */
export function lineScheme(move: Pick<Movement, "vatScheme">, settings?: SchemeSettings): VatScheme | "franchise" {
  if (settings?.vatExempt) return "franchise";
  if (move.vatScheme) return move.vatScheme;
  return settings?.vatMarginScheme ? "marge" : "normale";
}

/**
 * Rate and scheme a new sale line freezes. A consigned piece, or a franchise
 * shop, ignores the article's own choice; "marge" only exists in a shop under
 * the margin scheme.
 */
export function saleVat(
  product: Pick<Product, "vatRate" | "vatScheme" | "consignment">,
  settings?: Settings | null,
): { vatRate: number; vatScheme: VatScheme; purchaseVatRecoverable?: true } {
  const shopRate = vatRateOf(settings);
  const shopScheme: VatScheme = settings?.vatMarginScheme && !settings?.vatExempt ? "marge" : "normale";
  if (product.consignment || settings?.vatExempt) return { vatRate: shopRate, vatScheme: shopScheme };
  if (product.vatScheme === "normale" && Number.isFinite(product.vatRate) && product.vatRate! >= 0) {
    // In a margin-scheme shop, such a piece was bought from a pro with VAT it can recover.
    return shopScheme === "marge"
      ? { vatRate: product.vatRate!, vatScheme: "normale", purchaseVatRecoverable: true }
      : { vatRate: product.vatRate!, vatScheme: "normale" };
  }
  return { vatRate: shopRate, vatScheme: shopScheme };
}

/** Shop settings with the article's own rate, to turn its price into TTC (labels, sale form). */
export function productPriceSettings(
  product: Pick<Product, "vatRate" | "vatScheme" | "consignment">,
  settings?: Settings | null,
): Settings {
  return withSettings({ ...settings, vatRate: saleVat(product, settings).vatRate });
}

/** Value of the article form's VAT select: "boutique", "marge" or a rate ("5.5"). */
export function vatChoiceOf(product: Pick<Product, "vatRate" | "vatScheme">): string {
  if (product.vatScheme === "marge") return "marge";
  if (product.vatScheme === "normale" && Number.isFinite(product.vatRate)) return String(product.vatRate);
  return "boutique";
}

/** Product fields for a select value; "boutique" clears both. */
export function vatFieldsOf(choice: string): Pick<Product, "vatRate" | "vatScheme"> {
  if (choice === "marge") return { vatScheme: "marge" };
  const rate = Number(choice);
  if (choice !== "boutique" && choice.trim() !== "" && Number.isFinite(rate) && rate >= 0) {
    return { vatScheme: "normale", vatRate: rate };
  }
  return {};
}

/** Short French label, for the Excel export: "Boutique", "Marge" or "5,5 %". */
export function vatChoiceLabel(product: Pick<Product, "vatRate" | "vatScheme">): string {
  const choice = vatChoiceOf(product);
  if (choice === "boutique") return "Boutique";
  if (choice === "marge") return "Marge";
  return rateLabel(Number(choice));
}

/** French rate label, decimal comma: "5,5 %". */
export function rateLabel(rate: number): string {
  return `${String(rate).replace(".", ",")} %`;
}

/** Reads a label back (Excel import); unknown text gives undefined. */
export function parseVatChoice(text: string): Pick<Product, "vatRate" | "vatScheme"> | undefined {
  // Also accepts the article form's labels ("TVA normale 10 %", "Comme la boutique"…).
  const clean = text
    .trim()
    .toLocaleLowerCase("fr")
    .replace(/\s+/g, "")
    .replace(/^tva(normale)?/, "");
  if (clean === "boutique" || clean === "commelaboutique") return {};
  if (clean === "marge" || clean === "régimedelamarge" || clean === "regimedelamarge") return { vatScheme: "marge" };
  const match = /^(\d+(?:[.,]\d+)?)%?$/.exec(clean);
  if (!match) return undefined;
  return vatFieldsOf(match[1].replace(",", "."));
}

/**
 * VAT actually collected on a sale line: its VAT when it is under normal VAT,
 * nothing under the margin scheme (the VAT due there is on the margin) or the
 * franchise. Pass the shop's part of a consigned line (`shopSale`).
 */
export function collectedVat(move: Movement, settings?: SchemeSettings): { vat: number; rate: number | null } {
  if (lineScheme(move, settings) !== "normale") return { vat: 0, rate: null };
  const parts = splitMovementMoney(move);
  return { vat: parts.vat, rate: parts.rate };
}
