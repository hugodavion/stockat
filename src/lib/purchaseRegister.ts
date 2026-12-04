import { extraEntries } from "@/lib/customFields";
import { PAYMENT_LABEL } from "@/lib/categories";
import { formatDate, money } from "@/lib/format";
import type { CustomField, Movement, Party, Product } from "@/lib/types";

/**
 * Registre des achats : le « livre de police » legal des revendeurs d'objets
 * mobiliers (art. R321-3 et suivants du Code penal).
 * Chaque acquisition y figure dans l'ordre chronologique avec un numero
 * d'ordre, la description de l'objet, son prix, le mode de reglement et
 * l'identite du vendeur (piece d'identite pour un particulier).
 * Les achats annules restent listes, barres : un registre ne s'efface pas.
 */
export type RegisterEntry = {
  order: number;
  movementId: string;
  date: string;
  reference: string;
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
  payment: string;
  sellerName: string;
  sellerAddress: string;
  sellerIdentity: string;
  sellerBirth: string;
  voided: boolean;
  missingIdentity: boolean;
};

function describe(move: Movement, product: Product | undefined, fields: CustomField[]): string {
  const parts = [move.productName || product?.name || "Objet"];
  if (product?.category) parts.push(product.category);
  if (product?.description) parts.push(product.description);
  for (const entry of extraEntries(product?.extra, fields)) parts.push(`${entry.label} : ${entry.value}`);
  return parts.join(" · ");
}

/** Purchases that belong to the register (voided ones included: a register is never erased). */
function isPurchase(move: Pick<Movement, "type" | "reason">): boolean {
  // Pieces received on consignment belong to the register too, in the same numbering.
  return move.type === "entree" && (move.reason === "achat" || move.reason === "depot");
}

/** Consignment terms of a deposit line (" · Dépôt-vente : commission 30 %"). */
function depositNote(move: Movement, product: Product | undefined): string {
  if (move.reason !== "depot") return "";
  const terms = product?.consignment;
  if (typeof terms?.commissionPercent === "number") return ` · Dépôt-vente : commission ${terms.commissionPercent} %`;
  if (typeof terms?.netCents === "number") {
    return ` · Dépôt-vente : net promis ${money(terms.netCents / 100)}${terms.netGuaranteed ? " garanti" : ""}`;
  }
  return " · Dépôt-vente";
}

/** Next free register number: one more than the highest number already given. */
export function nextRegisterNumber(movements: Pick<Movement, "type" | "reason" | "registerNumber">[]): number {
  let max = 0;
  for (const move of movements) {
    if (isPurchase(move) && Number.isSafeInteger(move.registerNumber)) max = Math.max(max, move.registerNumber!);
  }
  return max + 1;
}

/**
 * Gives a register number to every purchase that has none, in chronological
 * order (date, then time of entry), after the numbers already given. Used by the
 * database migration and when restoring an old backup, so that the numbers seen
 * before stay the same. Changes the movements in place; returns those numbered.
 */
export function numberUnnumberedPurchases<T extends Movement>(movements: T[]): T[] {
  let next = nextRegisterNumber(movements);
  const missing = movements
    .filter((move) => isPurchase(move) && !Number.isSafeInteger(move.registerNumber))
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  for (const move of missing) {
    move.registerNumber = next;
    next += 1;
  }
  return missing;
}

export function buildRegister(
  movements: Movement[],
  products: Product[],
  parties: Party[],
  fields: CustomField[] = [],
): RegisterEntry[] {
  const productById = new Map(products.map((item) => [item.id, item]));
  const partyById = new Map(parties.map((item) => [item.id, item]));
  // Lots (achat en lot): objects and amount of each lot, voided purchases left out.
  const lots = new Map<string, { count: number; cents: number }>();
  for (const move of movements) {
    if (!isPurchase(move) || !move.lotId || move.voidedAt) continue;
    const lot = lots.get(move.lotId) ?? { count: 0, cents: 0 };
    lot.count += move.quantity;
    lot.cents += (move.unitPriceCents ?? Math.round(move.unitPrice * 100)) * move.quantity;
    lots.set(move.lotId, lot);
  }
  const lotNote = (move: Movement) => {
    const lot = move.lotId ? lots.get(move.lotId) : undefined;
    if (!lot) return "";
    return ` · Lot du ${formatDate(move.date)} : ${lot.count} objet${lot.count > 1 ? "s" : ""}, ${money(lot.cents / 100)} au total`;
  };
  // Numbered purchases in register order; any still unnumbered (should not
  // happen after the v6 migration) come after them, chronologically.
  const unnumbered = Number.MAX_SAFE_INTEGER;
  return movements
    .filter(isPurchase)
    .sort(
      (a, b) =>
        (a.registerNumber ?? unnumbered) - (b.registerNumber ?? unnumbered) ||
        a.date.localeCompare(b.date) ||
        a.createdAt.localeCompare(b.createdAt),
    )
    .map((move, index) => {
      const product = productById.get(move.productId);
      const party = move.partyId ? partyById.get(move.partyId) : undefined;
      const identity = move.sellerId ?? party?.identity;
      const idText = identity
        ? [
            identity.documentType,
            identity.documentNumber ? `n° ${identity.documentNumber}` : "",
            identity.documentDate ? `du ${identity.documentDate.split("-").reverse().join("/")}` : "",
            identity.documentAuthority ? `par ${identity.documentAuthority}` : "",
          ]
            .filter(Boolean)
            .join(" ")
        : "";
      const total = Math.round(move.unitPrice * move.quantity * 100) / 100;
      return {
        order: move.registerNumber ?? index + 1,
        movementId: move.id,
        date: move.date,
        reference: move.productReference || product?.reference || "",
        description: describe(move, product, fields) + lotNote(move) + depositNote(move, product),
        quantity: move.quantity,
        unitPrice: move.unitPrice,
        total,
        payment: move.paymentMethod ? PAYMENT_LABEL[move.paymentMethod] : "",
        sellerName: move.party || party?.name || "",
        sellerAddress: move.partyAddress || party?.address || "",
        sellerIdentity: idText,
        sellerBirth: identity?.birth ?? "",
        voided: Boolean(move.voidedAt),
        missingIdentity: !move.voidedAt && (!move.party || !idText),
      };
    });
}
