export const CATEGORIES = [
  "Table",
  "Chaise",
  "Fauteuil",
  "Canapé",
  "Buffet",
  "Commode",
  "Armoire",
  "Lit",
  "Luminaire",
  "Miroir",
  "Déco",
  "Autre",
] as const;

export const MAX_CATEGORY_LENGTH = 40;
export const MAX_CATEGORIES = 100;

/** Nettoie un nom de categorie saisi (espaces, longueur). Vide si invalide. */
export function cleanCategory(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, MAX_CATEGORY_LENGTH);
}

/** Dedoublonne (sans tenir compte de la casse) et nettoie une liste de categories. */
export function normalizeCategories(values: unknown): string[] | undefined {
  if (!Array.isArray(values)) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const name = cleanCategory(raw);
    const key = name.toLocaleLowerCase("fr");
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= MAX_CATEGORIES) break;
  }
  return out;
}

/**
 * Categories proposees a l'utilisateur : sa liste (ou la liste par defaut),
 * plus toute categorie encore portee par un article, pour qu'aucune ne disparaisse.
 */
export function categoryList(
  settings?: { categories?: string[] } | null,
  products: { category: string }[] = [],
): string[] {
  const base = settings?.categories ?? [...CATEGORIES];
  return normalizeCategories([...base, ...products.map((item) => item.category)]) ?? [];
}

export const PAYMENT_LABEL: Record<string, string> = {
  non_renseigne: "",
  especes: "Espèces",
  carte: "Carte bancaire",
  virement: "Virement",
  cheque: "Chèque",
  autre: "Autre",
  depot: "Dépôt-vente",
  restitution: "Rendu au déposant",
};

export const REASON_LABEL: Record<string, string> = {
  achat: "Achat",
  livraison: "Livraison fournisseur",
  vente: "Vente",
  retour: "Retour",
  perte: "Perte / casse",
  inventaire: "Inventaire",
  autre: "Autre",
};

export const TYPE_LABEL = {
  entree: "Entrée",
  sortie: "Sortie",
} as const;

export const ENTRY_REASONS = ["achat", "livraison", "retour", "inventaire", "autre"] as const;
export const EXIT_REASONS = ["vente", "perte", "inventaire", "autre"] as const;
