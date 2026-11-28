import { extraEntries } from "@/lib/customFields";
import { PAYMENT_LABEL } from "@/lib/categories";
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

export function buildRegister(
  movements: Movement[],
  products: Product[],
  parties: Party[],
  fields: CustomField[] = [],
): RegisterEntry[] {
  const productById = new Map(products.map((item) => [item.id, item]));
  const partyById = new Map(parties.map((item) => [item.id, item]));
  return movements
    .filter((move) => move.type === "entree" && move.reason === "achat")
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt))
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
        order: index + 1,
        movementId: move.id,
        date: move.date,
        reference: move.productReference || product?.reference || "",
        description: describe(move, product, fields),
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
