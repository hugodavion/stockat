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
