import { CATEGORIES } from "@/lib/categories";
import { fold } from "@/lib/assistant/normalize";
import type { PartyKind, ProductStatus } from "@/lib/types";

const QTY_WORDS: Record<string, number> = {
  un: 1,
  une: 1,
  deux: 2,
  trois: 3,
  quatre: 4,
  cinq: 5,
  six: 6,
  sept: 7,
  huit: 8,
  neuf: 9,
  dix: 10,
};

const PREFIX: Record<string, string> = {
  Table: "TBL",
  Chaise: "CHS",
  Fauteuil: "FAU",
  Canapé: "CAN",
  Buffet: "BFF",
  Commode: "CMD",
  Armoire: "ARM",
  Lit: "LIT",
  Luminaire: "LMP",
  Miroir: "MIR",
  Déco: "DEC",
  Autre: "ART",
};

export function extractAmounts(text: string): number[] {
  const out: number[] = [];
  const re = /(\d+(?:[.,]\d{1,2})?)\s*(?:€|euros?|eur)?/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const raw = match[1].replace(",", ".");
    const n = Number(raw);
    if (!Number.isFinite(n)) continue;
    const around = text.slice(Math.max(0, match.index - 12), match.index).toLowerCase();
    if (/\b(0\d|tel|phone)\b/.test(around)) continue;
    out.push(n);
  }
  return out;
}

const UNIT =
  "piece|pieces|exemplaire|exemplaires|chaises?|tables?|fauteuils?|canapes?|buffets?|commodes?|miroirs?|lampes?|tabourets?|lits?|meubles?|articles?";

export function extractQty(text: string): number | null {
  const folded = fold(text);
  const labeled = folded.match(/\b(?:quantite|qte|x)\s*(\d+)\b/);
  if (labeled) {
    const n = Number(labeled[1]);
    if (n > 0 && n < 500) return n;
  }
  const wordUnit = folded.match(new RegExp(`\\b(${Object.keys(QTY_WORDS).join("|")})\\s+(?:${UNIT})\\b`));
  if (wordUnit?.[1] && wordUnit[1] in QTY_WORDS) return QTY_WORDS[wordUnit[1]];
  const withUnit = folded.match(new RegExp(`\\b(\\d+)\\s*(?:${UNIT})\\b`));
  if (withUnit) {
    const n = Number(withUnit[1]);
    if (n > 0 && n < 500) return n;
  }
  return null;
}

export function looksLikeCorrection(text: string): boolean {
  const f = fold(text).replace(/'/g, " ");
  if (
    /^(quantite|qte|prix|montant|client|fournisseur|nom|cest|c est|plutot|en fait|correction|non le|non la|le prix|la quantite)\b/.test(
      f,
    )
  ) {
    return true;
  }
  if (/^\d+([.,]\d{1,2})?\s*(€|euros?|eur|pieces?|articles?)?$/.test(f)) return true;
  if (/^(mme|madame|monsieur|m\.)\s+\S/.test(f) && f.split(/\s+/).length <= 6) return true;
  return false;
}

export function extractPhone(text: string): string {
  const m = text.match(/0\d(?:[\s.-]?\d{2}){4}/);
  return m ? m[0].replace(/[.-]/g, " ").replace(/\s+/g, " ").trim() : "";
}

export function extractPartyName(text: string): string {
  const m = text.match(
    /(?:\b(?:a|à|chez|pour|client(?:e)?|fournisseur)\s+)((?:(?:mme|m\.|madame|monsieur)\s+)?[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' -]{1,42})/i,
  );
  if (!m) {
    const courtesy = text.match(/\b(?:(?:mme|madame|monsieur|m\.)\s+[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' -]{1,42})/i);
    if (!courtesy) return "";
    return tidyName(courtesy[0]);
  }
  const chunk = m[1].replace(/\s+\d.*$/, "").replace(/\s+(euro|€).*$/i, "").trim();
  if (/^\d/.test(chunk)) return "";
  return tidyName(chunk);
}

function tidyName(value: string): string {
  return value
    .replace(/\b(euros?|eur|pieces?)\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function extractStatus(text: string): ProductStatus | null {
  const f = fold(text);
  if (/\breserv/.test(f) || /\breserve\b/.test(f)) return "reserve";
  if (/\brestaur/.test(f)) return "restauration";
  if (/\ben stock\b/.test(f) && !/\bvendu\b/.test(f)) return "en_stock";
  if (/\b(marquer|mettre|passer).*\bvendu\b/.test(f) || /\bstatut vendu\b/.test(f)) return "vendu";
  return null;
}

export function guessCategory(name: string): string {
  const f = fold(name);
  const rules: [RegExp, string][] = [
    [/table|bureau/, "Table"],
    [/chaise|tabouret/, "Chaise"],
    [/fauteuil/, "Fauteuil"],
    [/canape|sofa/, "Canapé"],
    [/buffet|vaisselier/, "Buffet"],
    [/commode/, "Commode"],
    [/armoire|penderie/, "Armoire"],
    [/\blit\b|tete de lit/, "Lit"],
    [/lampe|luminaire|applique|suspension/, "Luminaire"],
    [/miroir/, "Miroir"],
    [/deco|vase|cadre/, "Déco"],
  ];
  for (const [re, category] of rules) {
    if (re.test(f) && CATEGORIES.includes(category as (typeof CATEGORIES)[number])) return category;
  }
  return "Autre";
}

export function nextReference(category: string, references: string[]): string {
  const prefix = PREFIX[category] ?? "ART";
  let max = 0;
  for (const ref of references) {
    const m = ref.toUpperCase().match(new RegExp(`^${prefix}-(\\d+)$`));
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}-${String(max + 1).padStart(3, "0")}`;
}

export function extractAchatVente(text: string): { purchase?: number; sale?: number } {
  const f = text;
  const purchase = f.match(
    /(?:achat|achete|achetée|achetee|acheté|paye|payé|payee)\s*(?:a|à|pour)?\s*(\d+(?:[.,]\d{1,2})?)/i,
  );
  const sale = f.match(
    /(?:vente|vendre|vendu|vendue|prix de vente)\s*(?:a|à|pour)?\s*(\d+(?:[.,]\d{1,2})?)/i,
  );
  const out: { purchase?: number; sale?: number } = {};
  if (purchase) out.purchase = Number(purchase[1].replace(",", "."));
  if (sale) out.sale = Number(sale[1].replace(",", "."));
  return out;
}

export function looksLikeConfirm(text: string): boolean {
  return /^(oui|ouais|ok|okay|daccord|d accord|vas y|vas-y|confirme|confirmer|cest bon|c est bon|go|volontiers|nickel)\b/i.test(
    fold(text).replace(/-/g, " "),
  );
}

export function looksLikeCancel(text: string): boolean {
  return /^(non|annule|annuler|oublie|stop|laisse|laisse tomber|non merci)\b/i.test(fold(text));
}

export function looksLikeHelp(text: string): boolean {
  const f = fold(text);
  return /^(aide|help|hello|salut|\?)$/.test(f) || /\b(comment|que (puis|peux)|exemples?)\b/.test(f);
}

export function looksLikeCa(text: string): boolean {
  const f = fold(text);
  return /\b(ca|chiffre|marge|recette|affaires)\b/.test(f);
}

export function looksLikeAlerts(text: string): boolean {
  const f = fold(text);
  return /\b(alerte|seuil|rupture|manque|plus en stock|sous le seuil)\b/.test(f);
}

export function looksLikeStock(text: string): boolean {
  const f = fold(text);
  return /\b(stock|reste|rester|combien|dispo|disponible|il en reste)\b/.test(f);
}

export function looksLikeSale(text: string): boolean {
  const f = fold(text);
  return /\b(vendu|vendue|vendre|vente|jai vendu|on a vendu)\b/.test(f);
}

export function looksLikePurchase(text: string): boolean {
  const f = fold(text);
  return /\b(achete|achetee|achat|entre|entree|recu|recue|livraison|ramene|ramenee)\b/.test(f) &&
    !looksLikeSale(text);
}

export function looksLikeAddProduct(text: string): boolean {
  const f = fold(text);
  return /\b(ajout|ajoute|ajouter|nouveau (meuble|article|produit)|nouvel article|rentre un|rentre une|cree|creer)\b/.test(
    f,
  );
}

export function looksLikeAddParty(text: string): boolean {
  const f = fold(text);
  return /\b(nouveau client|nouvelle cliente|nouveau fournisseur|ajouter (un |une )?(client|cliente|fournisseur))\b/.test(
    f,
  );
}

export function looksLikeUpdate(text: string): boolean {
  const f = fold(text);
  return /\b(change|changer|modifie|modifier|passe|passer|mets|mettre|prix|statut|reserve|restaur)\b/.test(f);
}

export function looksLikeAdjust(text: string): boolean {
  const f = fold(text);
  return /\b(inventaire|stock reel|reellement|j en ai compte|j ai compte|corrige(r)? le stock|mettre le stock|stock a \d+)\b/.test(
    f,
  );
}

export function looksLikeReturn(text: string): boolean {
  const f = fold(text);
  return /\b(rendu|rendue|retour|a rendu|ont rendu|retour client)\b/.test(f);
}

export function looksLikeLoss(text: string): boolean {
  const f = fold(text);
  return /\b(casse|cassee|perdu|perdue|perte|abime|abimee)\b/.test(f);
}

export function extractCounted(text: string): number | null {
  const labeled = fold(text).match(
    /\b(?:stock(?: reel)?|inventaire|compte|comptee|reellement|a)\s*(?:de |du |des )?(?:est |a )?\s*(\d+)\b/,
  );
  if (labeled) {
    const n = Number(labeled[1]);
    if (n >= 0 && n < 500) return n;
  }
  return extractQty(text);
}

export function partyKindFromText(text: string): PartyKind {
  return /\bfournisseur\b/.test(fold(text)) ? "fournisseur" : "client";
}

export function stripIntent(text: string): string {
  return text
    .replace(
      /\b(j['’]?ai vendu|j['’]?ai acheté|j['’]?ai achete|vendre|vendu|vendue|vente de|une vente|acheter|acheté|achete|achat de|ajoute|ajouter|ajout|nouveau meuble|nouvel article|nouveau produit|combien de|il reste|stock de|stock du|le stock|change le|changer le|mets le|mettre le)\b/gi,
      " ",
    )
    .replace(/\d+(?:[.,]\d{1,2})?\s*(?:€|euros?|eur)?/gi, " ")
    .replace(
      /(?:\b(?:a|à|chez|pour|client(?:e)?|fournisseur)\s+)(?:mme|m\.|madame|monsieur)?\s*[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' -]{1,42}/gi,
      " ",
    )
    .replace(/\b(mme|madame|monsieur|m\.)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export { PREFIX };
