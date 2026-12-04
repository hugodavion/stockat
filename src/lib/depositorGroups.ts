import { consignmentState, saleOwedCents, type ConsignmentState } from "@/lib/consignment";
import { rayonList, rayonOf } from "@/lib/rayons";
import type { Movement, Party, Product, Settings } from "@/lib/types";

/**
 * The Dépôt-vente tab's data: consigned pieces grouped by depositor, then
 * narrowed to one rayon (furniture, clothes...) for display.
 */

export type DepositPiece = { product: Product; state: ConsignmentState; owedCents: number };
export type DepositorGroup = { partyId: string; name: string; pieces: DepositPiece[]; dueCents: number };

/** Pieces grouped by depositor (sorted by name), with what is owed for their sold pieces. */
export function depositorGroups(products: Product[], movements: Movement[], parties: Party[], now: Date): DepositorGroup[] {
  const byParty = new Map<string, DepositPiece[]>();
  for (const product of products) {
    const state = consignmentState(product, movements, now);
    if (!state) continue;
    const piece = { product, state, owedCents: saleOwedCents(product, movements) };
    const list = byParty.get(product.consignment!.partyId) ?? [];
    list.push(piece);
    byParty.set(product.consignment!.partyId, list);
  }
  return [...byParty.entries()]
    .map(([partyId, pieces]) => ({
      partyId,
      name: parties.find((item) => item.id === partyId)?.name ?? "Déposant inconnu",
      pieces: pieces.sort((a, b) => a.product.reference.localeCompare(b.product.reference)),
      dueCents: pieces.filter((piece) => piece.state === "a_reverser").reduce((sum, piece) => sum + piece.owedCents, 0),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

/**
 * Groups as shown for a rayon tab. Only the listed pieces are filtered: the
 * amount owed stays the depositor's whole amount, since a payout or a statement
 * covers every piece. `otherPieces` / `otherRayons` say what the tab hides, so
 * the shop is not surprised by an amount that includes them. "En cours"
 * (showAll false) leaves out pieces already paid out or handed back.
 */
export function groupsForRayon(
  groups: DepositorGroup[],
  rayon: string,
  settings: Pick<Settings, "rayons" | "categoryRayons" | "categories"> | null | undefined,
  showAll: boolean,
): (DepositorGroup & { otherPieces: number; otherRayons: string[] })[] {
  const order = rayonList(settings);
  return groups
    .map((group) => {
      const current = showAll ? group.pieces : group.pieces.filter((piece) => piece.state !== "reverse" && piece.state !== "rendu");
      const inRayon = (piece: DepositPiece) => rayon === "tous" || rayonOf(piece.product.category, settings) === rayon;
      const others = current.filter((piece) => !inRayon(piece));
      const otherNames = new Set(others.map((piece) => rayonOf(piece.product.category, settings)));
      return {
        ...group,
        pieces: current.filter(inRayon),
        otherPieces: others.length,
        otherRayons: order.filter((name) => otherNames.has(name)),
      };
    })
    .filter((group) => group.pieces.length);
}
