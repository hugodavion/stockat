import { fold } from "@/lib/normalize";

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
