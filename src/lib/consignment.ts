/**
 * Consignment (dépôt-vente): the shop sells a piece on behalf of a depositor
 * and keeps a commission. Only that commission is the shop's revenue and
 * margin; the rest is owed to the depositor.
 */
import { money } from "@/lib/format";
import type { Consignment, Movement, Product } from "@/lib/types";

/** Local day AAAA-MM-JJ (kept here: receiptsBook imports this module). */
const today = (now: Date) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

type Terms = Pick<Consignment, "commissionPercent" | "netCents" | "netGuaranteed">;

export type ConsignmentState = "en_depot" | "echu" | "a_reverser" | "reverse" | "rendu";

export const CONSIGNMENT_STATE_LABEL: Record<ConsignmentState, string> = {
  en_depot: "En dépôt",
  echu: "Contrat échu",
  a_reverser: "À reverser",
  reverse: "Reversé",
  rendu: "Rendu",
};

/**
 * The shop's commission on a price actually paid. A percentage always applies
 * to that price. With a promised net, a lower price is shared (the shop gets
 * nothing, never less) unless the net is guaranteed (the shop pays the gap).
 */
export function commissionCents(terms: Terms, priceCents: number): number {
  if (typeof terms.commissionPercent === "number") return Math.round((priceCents * terms.commissionPercent) / 100);
  const margin = priceCents - (terms.netCents ?? 0);
  return terms.netGuaranteed ? margin : Math.max(0, margin);
}

/** What the depositor gets for a piece sold at `priceCents`. */
export function owedCents(terms: Terms, priceCents: number): number {
  return priceCents - commissionCents(terms, priceCents);
}

const lineCents = (move: Movement) =>
  (Number.isSafeInteger(move.unitPriceCents) ? move.unitPriceCents! : Math.round(move.unitPrice * 100)) * move.quantity;

/** The active (non-voided) sale line of a piece, if any. */
function activeSale(product: Product, movements: Movement[]): Movement | undefined {
  return movements.find(
    (move) => move.productId === product.id && move.type === "sortie" && move.reason === "vente" && !move.voidedAt,
  );
}

/** Where a consigned piece stands; null for a piece the shop owns. */
export function consignmentState(product: Product, movements: Movement[], now: Date): ConsignmentState | null {
  const terms = product.consignment;
  if (!terms) return null;
  if (terms.returnedAt) return "rendu";
  if (terms.paidAt) return "reverse";
  if (activeSale(product, movements)) return "a_reverser";
  if (terms.endDate && terms.endDate < today(now)) return "echu";
  return "en_depot";
}

/** Amount owed to the depositor for the piece's sale (0 while unsold). */
export function saleOwedCents(product: Product, movements: Movement[]): number {
  const move = activeSale(product, movements);
  if (!move) return 0;
  return lineCents(move) - (move.consignmentCommissionCents ?? 0);
}

/**
 * The shop's part of a sale line: for a consigned piece, the commission with no
 * cost, so revenue and margin code can stay unchanged. Other lines come back
 * as they are (same object).
 */
export function shopSale(move: Movement): Movement {
  if (typeof move.consignmentCommissionCents !== "number") return move;
  const unitCents = move.consignmentCommissionCents / Math.max(1, move.quantity);
  return {
    ...move,
    unitPriceCents: unitCents,
    unitPrice: unitCents / 100,
    unitCostCents: 0,
    unitCost: 0,
    purchaseUnitCostCents: 0,
    restorationUnitCostCents: 0,
  };
}

/** Terms of a piece in a few words: "30 %" or "net 200,00 € garanti". */
export function termsText(product: Pick<Product, "consignment">): string {
  const terms = product.consignment;
  if (!terms) return "";
  if (typeof terms.commissionPercent === "number") return `${terms.commissionPercent} %`;
  return `net ${money((terms.netCents ?? 0) / 100)}${terms.netGuaranteed ? " garanti" : ""}`;
}
