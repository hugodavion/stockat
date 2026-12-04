import { shopSale } from "@/lib/consignment";
import { lineScheme, splitMovementMoney } from "@/lib/vat";
import type { MarginMode, Movement, Settings } from "@/lib/types";

/**
 * Trois facons de lire la marge d'une vente :
 * - ttc       : prix de vente TTC - prix d'achat (lecture "caisse", TVA comprise)
 * - ht        : prix de vente HT  - prix d'achat (regime de TVA classique)
 * - tva-marge : marge TTC moins la TVA due sur cette marge (regime de la TVA
 *               sur la marge, courant pour les biens d'occasion achetes a des
 *               particuliers). TVA due = marge TTC x taux / (100 + taux).
 */
export const MARGIN_MODES: { id: MarginMode; label: string; short: string; hint: string }[] = [
  {
    id: "ttc",
    label: "Marge TTC",
    short: "TTC",
    hint: "Prix de vente TTC moins prix d'achat. Ce que vous gardez en caisse, TVA comprise.",
  },
  {
    id: "ht",
    label: "Marge HT (TVA classique)",
    short: "HT",
    hint: "Prix de vente HT moins prix d'achat. Pour une boutique qui facture la TVA sur tout le prix.",
  },
  {
    id: "tva-marge",
    label: "Marge nette (TVA sur marge)",
    short: "TVA sur marge",
    hint: "Marge TTC moins la TVA due sur cette marge. Régime courant pour l'occasion achetée à des particuliers.",
  },
];

export type MarginSet = {
  /** Marge calculee sur le prix tel qu'il a ete saisi (comportement historique). */
  entered: number;
  ttc: number;
  ht: number;
  vatOnMargin: number;
  /** TVA due au titre du regime de la TVA sur la marge. */
  vatDueOnMargin: number;
};

export const EMPTY_MARGINS: MarginSet = { entered: 0, ttc: 0, ht: 0, vatOnMargin: 0, vatDueOnMargin: 0 };

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Les trois marges d'une vente, a partir de son prix et de son cout d'achat.
 * `settings` sert a reconnaitre une ligne a TVA normale dans une boutique au
 * regime de la marge (article achete neuf a un pro) : son prix d'achat a ete
 * saisi TTC et la TVA en est recuperable, donc la marge se lit en HT.
 */
export function saleMargins(
  sold: Movement,
  cost: number,
  settings?: Pick<Settings, "vatExempt" | "vatMarginScheme"> | null,
): MarginSet {
  // A consigned piece: the margin is the commission (its cost is 0 at sale time).
  const move = shopSale(sold);
  const parts = splitMovementMoney(move);
  const entered = Number.isSafeInteger(move.unitPriceCents)
    ? ((move.unitPriceCents ?? 0) * move.quantity) / 100
    : move.unitPrice * move.quantity;
  const grossTtc = parts.ttc - cost;
  if (settings?.vatMarginScheme && !settings.vatExempt && lineScheme(move, settings) === "normale") {
    // Only the purchase part carries recoverable VAT; restoration stays as entered.
    const purchase = Number.isSafeInteger(move.purchaseUnitCostCents)
      ? ((move.purchaseUnitCostCents ?? 0) * move.quantity) / 100
      : cost;
    const costHt = (purchase * 100) / (100 + parts.rate) + (cost - purchase);
    const ht = round(parts.ht - costHt);
    return { entered: entered - cost, ttc: grossTtc, ht, vatOnMargin: ht, vatDueOnMargin: 0 };
  }
  const vatDueOnMargin = grossTtc > 0 ? round((grossTtc * parts.rate) / (100 + parts.rate)) : 0;
  return {
    entered: entered - cost,
    ttc: grossTtc,
    ht: parts.ht - cost,
    vatOnMargin: grossTtc - vatDueOnMargin,
    vatDueOnMargin,
  };
}

export function addMargins(a: MarginSet, b: MarginSet): MarginSet {
  return {
    entered: a.entered + b.entered,
    ttc: a.ttc + b.ttc,
    ht: a.ht + b.ht,
    vatOnMargin: a.vatOnMargin + b.vatOnMargin,
    vatDueOnMargin: a.vatDueOnMargin + b.vatDueOnMargin,
  };
}

/**
 * Mode choisi dans les reglages. Sans choix explicite, on garde le calcul
 * historique de Stockat (prix tel que saisi), pour ne rien changer aux chiffres
 * des boutiques existantes.
 */
export function marginModeOf(settings?: Pick<Settings, "marginMode" | "pricesAreTtc"> | null): MarginMode {
  if (settings?.marginMode) return settings.marginMode;
  return settings?.pricesAreTtc === 0 ? "ht" : "ttc";
}

/** Valeur de la marge mise en avant. `undefined` = calcul historique. */
export function pickMargin(set: MarginSet, mode: MarginMode | undefined): number {
  if (mode === "ttc") return set.ttc;
  if (mode === "ht") return set.ht;
  if (mode === "tva-marge") return set.vatOnMargin;
  return set.entered;
}

export function marginLabel(mode: MarginMode): string {
  return MARGIN_MODES.find((item) => item.id === mode)?.label ?? "Marge";
}
