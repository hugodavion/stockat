import { fold, STOP } from "@/lib/normalize";
import { saleRevenue } from "@/lib/stock";
import type { Movement, Party, ProductRow } from "@/lib/types";

const sameName = (a: string, b: string) =>
  a.trim().replace(/\s+/g, " ").toLocaleLowerCase("fr") === b.trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");

/** Ventes (non annulees) faites a ce client, la plus recente d'abord. */
export function purchasesOf(party: Party, movements: Movement[]): Movement[] {
  return movements
    .filter(
      (move) =>
        !move.voidedAt &&
        move.type === "sortie" &&
        move.reason === "vente" &&
        (move.partyId ? move.partyId === party.id : Boolean(move.party) && sameName(move.party, party.name)),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** Achats (non annules) faits a ce fournisseur, le plus recent d'abord. */
export function suppliesOf(party: Party, movements: Movement[]): Movement[] {
  return movements
    .filter(
      (move) =>
        !move.voidedAt &&
        move.type === "entree" &&
        (move.partyId ? move.partyId === party.id : Boolean(move.party) && sameName(move.party, party.name)),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function clientSummary(party: Party, movements: Movement[]) {
  const sales = purchasesOf(party, movements);
  const receipts = new Set(sales.map((move) => move.saleId ?? move.receiptNumber ?? move.id));
  return {
    sales,
    visits: receipts.size,
    // What the client paid: the full price, even for a consigned piece (whose revenue is the commission).
    total: sales.reduce((sum, move) => sum + saleRevenue({ ...move, consignmentCommissionCents: undefined }), 0),
    last: sales[0]?.date ?? null,
  };
}

/** Mots utiles d'une envie : "buffet chene" -> ["buffet", "chene"]. */
export function wishWords(wish: string): string[] {
  return fold(wish)
    .split(" ")
    .filter((word) => word.length >= 3 && !STOP.has(word));
}

export function wishLines(party: Pick<Party, "wishes">): string[] {
  return (party.wishes ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export type WishMatch = { party: Party; wish: string; product: ProductRow };

/**
 * Articles en stock qui correspondent a une envie de client (tous les mots de
 * l'envie se retrouvent dans le nom, la categorie, la description ou les
 * champs personnalises), hors articles deja signales a ce client.
 */
export function wishMatches(parties: Party[], rows: ProductRow[]): WishMatch[] {
  const inStock = rows
    .filter((row) => row.available > 0 && row.archived === 0)
    .map((row) => ({
      row,
      hay: ` ${fold(`${row.name} ${row.category} ${row.description} ${Object.values(row.extra ?? {}).join(" ")}`)} `,
    }));
  const out: WishMatch[] = [];
  for (const party of parties) {
    if (party.kind !== "client") continue;
    const done = new Set(party.notifiedProductIds ?? []);
    for (const wish of wishLines(party)) {
      const words = wishWords(wish);
      if (!words.length) continue;
      for (const { row, hay } of inStock) {
        if (done.has(row.id)) continue;
        // Accepte le pluriel simple : "chaises" trouve "chaise" et inversement.
        const hit = words.every((word) => hay.includes(word) || hay.includes(word.replace(/s$/, "")));
        if (hit && !out.some((item) => item.party.id === party.id && item.product.id === row.id)) {
          out.push({ party, wish, product: row });
        }
      }
    }
  }
  return out;
}
