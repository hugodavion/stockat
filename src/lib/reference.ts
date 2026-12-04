import { fold } from "@/lib/normalize";
import { rayonOf } from "@/lib/rayons";

/** Canonical form of a typed reference: trimmed, single spaces, upper case ("tbl-1 " -> "TBL-1"). */
export function normalizeReference(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLocaleUpperCase("fr");
}

/** Usual reference prefix for each default category. */
const PREFIX: Record<string, string> = {
  Table: "TBL",
  Chaise: "CHS",
  Fauteuil: "FAU",
  Canapé: "CAN",
  Buffet: "BUF",
  Commode: "COM",
  Armoire: "ARM",
  Lit: "LIT",
  Luminaire: "LMP",
  Miroir: "MIR",
  Déco: "DEC",
  Autre: "ART",
};

/** Prefix for a category: the usual one, else the first three letters ("Vaisselier" -> "VAI"). */
export function referencePrefix(category: string): string {
  if (PREFIX[category]) return PREFIX[category];
  const letters = fold(category).replace(/[^a-z]/g, "").toUpperCase();
  return letters.length >= 2 ? letters.slice(0, 3) : "ART";
}

/**
 * Next free reference for a category, e.g. "BUF-004" when BUF-001 to BUF-003 exist.
 * Only a suggestion: the shop can still type its own reference.
 */
export function suggestReference(category: string, references: string[]): string {
  const prefix = referencePrefix(category);
  const pattern = new RegExp(`^${prefix}-(\\d+)$`, "i");
  let max = 0;
  for (const reference of references) {
    const match = reference.trim().match(pattern);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}-${String(max + 1).padStart(3, "0")}`;
}

type RefProduct = { id?: string; reference: string; name?: string; category: string; createdAt?: string };
type RefSettings = Parameters<typeof rayonOf>[1];

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The product created last in a rayon, or undefined. */
function newestIn<T extends RefProduct>(products: T[], rayon: string, settings: RefSettings): T | undefined {
  let newest: T | undefined;
  for (const product of products) {
    if (rayonOf(product.category, settings) !== rayon) continue;
    if (!newest || (product.createdAt ?? "") > (newest.createdAt ?? "")) newest = product;
  }
  return newest;
}

/**
 * Next reference for a new article of a rayon, following the shop's habit:
 * - its newest article uses the per-category scheme ("TBL-004"): same as `suggestReference`;
 * - it ends with a number ("M245", "V-009"): same start, highest number of that start
 *   over the whole shop (references are unique everywhere) plus one, same digit count;
 * - otherwise the per-category suggestion.
 * `taken` lists references already handed out in the same entry (lot, deposit).
 */
export function nextReference(
  products: RefProduct[],
  rayon: string,
  category: string,
  settings: RefSettings,
  taken: string[] = [],
): string {
  const all = [...products.map((item) => item.reference), ...taken];
  const newest = newestIn(products, rayon, settings);
  const reference = newest?.reference.trim() ?? "";
  const categoryScheme = newest && new RegExp(`^${referencePrefix(newest.category)}-\\d+$`, "i").test(reference);
  const match = /^(.*?)(\d+)$/.exec(reference);
  // Beyond 12 digits it is a barcode, not a running number (and Number() would round it).
  if (!newest || categoryScheme || !match || match[2].length > 12) return suggestReference(category, all);
  const [, start, digits] = match;
  const pattern = new RegExp(`^${escapeRegExp(start)}(\\d+)$`, "i");
  let max = 0;
  for (const item of all) {
    const found = pattern.exec(item.trim());
    if (found) max = Math.max(max, Number(found[1]));
  }
  return `${start}${String(max + 1).padStart(digits.length, "0")}`;
}

/** The reference of the article created last in a rayon, for the "Dernière référence" hint. */
export function lastReference(
  products: RefProduct[],
  rayon: string,
  settings: RefSettings,
): { reference: string; name: string; createdAt: string } | null {
  const newest = newestIn(products, rayon, settings);
  return newest ? { reference: newest.reference, name: newest.name ?? "", createdAt: newest.createdAt ?? "" } : null;
}

/** The article already carrying a reference (same comparison as the save), except `exceptId`. */
export function referenceOwner<T extends RefProduct>(products: T[], reference: string, exceptId?: string): T | undefined {
  const wanted = normalizeReference(reference);
  if (!wanted) return undefined;
  return products.find((item) => item.id !== exceptId && normalizeReference(item.reference) === wanted);
}
