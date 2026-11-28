import { CATEGORIES } from "@/lib/categories";
import { fold } from "@/lib/assistant/normalize";
import type { PartyKind, ProductStatus } from "@/lib/types";

const QTY_WORDS: Record<string, number> = {
  un: 1,
  une: 1,
  a: 1,
  an: 1,
  one: 1,
  deux: 2,
  two: 2,
  trois: 3,
  three: 3,
  quatre: 4,
  four: 4,
  cinq: 5,
  five: 5,
  six: 6,
  sept: 7,
  seven: 7,
  huit: 8,
  eight: 8,
  neuf: 9,
  nine: 9,
  dix: 10,
  ten: 10,
};

const UNIT =
  "piece|pieces|exemplaire|exemplaires|item|items|chairs?|chaises?|tables?|fauteuils?|armchairs?|canapes?|sofas?|buffets?|commodes?|sideboards?|wardrobes?|armoires?|miroirs?|mirrors?|lampes?|lamps?|tabourets?|stools?|lits?|beds?|meubles?|furniture|articles?";

const COURTESY = "mme|madame|monsieur|m\\.|mrs|mr|ms|miss";

export function extractAmounts(text: string): number[] {
  const out: number[] = [];
  const re = /(\d+(?:[.,]\d{1,2})?)\s*(?:€|euros?|eur|usd|gbp|\$|£)?/gi;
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

export function extractQty(text: string): number | null {
  const folded = fold(text);
  const labeled = folded.match(/\b(?:quantite|quantity|qty|qte|x)\s*(\d+)\b/);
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
    /^(quantite|quantity|qty|qte|prix|price|montant|amount|client|customer|fournisseur|supplier|vendor|nom|name|cest|c est|plutot|en fait|actually|rather|correction|non le|non la|le prix|la quantite|the price|the qty|the quantity)\b/.test(
      f,
    )
  ) {
    return true;
  }
  if (/^\d+([.,]\d{1,2})?\s*(€|euros?|eur|usd|gbp|\$|£|pieces?|articles?|items?)?$/.test(f)) return true;
  if (new RegExp(`^(${COURTESY})\\s+\\S`).test(f) && f.split(/\s+/).length <= 6) return true;
  return false;
}

export function extractPhone(text: string): string {
  const fr = text.match(/0\d(?:[\s.-]?\d{2}){4}/);
  if (fr) return fr[0].replace(/[.-]/g, " ").replace(/\s+/g, " ").trim();
  const intl = text.match(/\+\d[\d\s.-]{8,16}\d/);
  return intl ? intl[0].replace(/[.-]/g, " ").replace(/\s+/g, " ").trim() : "";
}

export function extractPartyName(text: string): string {
  const m = text.match(
    new RegExp(
      `(?:(?:\\b(?:from|to|at|for|chez|pour|client(?:e)?|customer|fournisseur|supplier|vendor)|à|bought from|sold to)\\s+)((?:(?:${COURTESY})\\s+)?[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' -]{1,42})`,
      "i",
    ),
  );
  if (!m) {
    const courtesy = text.match(new RegExp(`\\b(?:(?:${COURTESY})\\s+[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' -]{1,42})`, "i"));
    if (!courtesy) return "";
    return tidyName(courtesy[0]);
  }
  const chunk = m[1].replace(/\s+\d.*$/, "").replace(/\s+(euro|€|usd|gbp).*$/i, "").trim();
  if (/^\d/.test(chunk)) return "";
  return tidyName(chunk);
}

function tidyName(value: string): string {
  return value
    .replace(/\b(euros?|eur|pieces?|items?|achat|vente|prix|purchase|sale|price)\b.*$/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function tidyProductName(name: string): string {
  const value = name.replace(/\s+/g, " ").trim();
  if (!value) return "";
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function extractStatus(text: string): ProductStatus | null {
  const f = fold(text);
  if (/\breserv/.test(f) || /\breserve\b/.test(f) || /\breserved\b/.test(f)) return "reserve";
  if (/\brestaur/.test(f) || /\brestor/.test(f)) return "restauration";
  if ((/\ben stock\b/.test(f) || /\bin stock\b/.test(f)) && !/\bvendu\b/.test(f) && !/\bsold\b/.test(f)) {
    return "en_stock";
  }
  if (
    /\b(marquer|mettre|passer|mark|set).*\b(vendu|sold)\b/.test(f) ||
    /\bstatut vendu\b/.test(f) ||
    /\bstatus sold\b/.test(f)
  ) {
    return "vendu";
  }
  return null;
}

export function guessCategory(name: string): string {
  const f = fold(name);
  const rules: [RegExp, string][] = [
    [/table|bureau|desk/, "Table"],
    [/chaise|chair|tabouret|stool/, "Chaise"],
    [/fauteuil|armchair/, "Fauteuil"],
    [/canape|sofa|couch/, "Canapé"],
    [/buffet|vaisselier|sideboard/, "Buffet"],
    [/commode/, "Commode"],
    [/armoire|penderie|wardrobe/, "Armoire"],
    [/\blit\b|tete de lit|bed\b/, "Lit"],
    [/lampe|luminaire|applique|suspension|lamp\b/, "Luminaire"],
    [/miroir|mirror/, "Miroir"],
    [/deco|vase|cadre|frame/, "Déco"],
  ];
  for (const [re, category] of rules) {
    if (re.test(f) && CATEGORIES.includes(category as (typeof CATEGORIES)[number])) return category;
  }
  return "Autre";
}

export function normalizeReference(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLocaleUpperCase("fr");
}

export function extractReference(text: string): string | null {
  const labeled = text.match(
    /(?:\br[ée]f(?:[ée]rence)?|\breference\b|\bcode\b)\s*[:#-]?\s*([A-Za-z0-9][A-Za-z0-9._-]{0,39})/i,
  );
  if (labeled) {
    const value = normalizeReference(labeled[1].replace(/[.,;:!?]+$/, ""));
    return value || null;
  }
  const bare = text.trim().match(/^([A-Za-z][A-Za-z0-9._-]{1,39})$/);
  if (!bare || /^(oui|non|ok|okay|achat|vente|yes|no)$/i.test(bare[1])) return null;
  return normalizeReference(bare[1]);
}

export function extractAchatVente(text: string): { purchase?: number; sale?: number } {
  const purchase = text.match(
    /(?:achat|achete|achetée|achetee|acheté|paye|payé|payee|purchase|cost|bought|buy|paid)\s*(?:a|à|pour|at|for)?\s*(\d+(?:[.,]\d{1,2})?)/i,
  );
  const sale = text.match(
    /(?:vente|vendre|vendu|vendue|prix de vente|selling price|sale price|\bsale\b|sell(?:ing)?|sold)\s*(?:a|à|pour|at|for)?\s*(\d+(?:[.,]\d{1,2})?)/i,
  );
  const out: { purchase?: number; sale?: number } = {};
  if (purchase) out.purchase = Number(purchase[1].replace(",", "."));
  if (sale) out.sale = Number(sale[1].replace(",", "."));
  return out;
}

export function looksLikeConfirm(text: string): boolean {
  return /^(oui|ouais|ok|okay|daccord|d accord|vas y|vas-y|confirme|confirmer|cest bon|c est bon|go|volontiers|nickel|yes|yep|yeah|sure|confirm|confirmed|do it)\b/i.test(
    fold(text).replace(/-/g, " "),
  );
}

export function looksLikeCancel(text: string): boolean {
  return /^(non|annule|annuler|oublie|stop|laisse|laisse tomber|non merci|no|nope|cancel|nevermind|never mind|forget|abort|forget it)\b/i.test(
    fold(text),
  );
}

export function looksLikeGreeting(text: string): boolean {
  return /^(aide|help|hello|hi|hey|salut|bonjour|bonsoir|coucou|menu|\?|thanks|merci|thank you)$/.test(fold(text));
}

export function looksLikeHelp(text: string): boolean {
  if (looksLikeGreeting(text)) return true;
  const f = fold(text);
  if (looksLikeSale(text) || looksLikePurchase(text) || looksLikeAddProduct(text) || looksLikeCa(text)) {
    return false;
  }
  return /\b(comment|exemple|exemples|indication|indications|que (puis|peux|faire)|ca marche|sais pas|je (ne )?(sais|comprends)|peux tu|explique|how (does|do|can)|what can (i|you)|examples?|i don t (know|understand)|stuck|bloque|bloqué)\b/.test(
    f,
  );
}

export function looksLikeCa(text: string): boolean {
  const f = fold(text);
  return (
    /^(ca|le ca)$/.test(f) ||
    /\b(chiffre|marge|recette|affaires|ca du mois|ca de l annee|ca de l an|revenue|turnover|sales figures|this month s sales)\b/.test(
      f,
    )
  );
}

export function looksLikeAlerts(text: string): boolean {
  const f = fold(text);
  return /\b(alerte|seuil|rupture|manque|plus en stock|sous le seuil|low stock|out of stock|below (the )?threshold|alerts?)\b/.test(
    f,
  );
}

export function looksLikeStock(text: string): boolean {
  const f = fold(text);
  if (/^(liste|catalogue|articles|meubles|stock|list|catalog|inventory)$/.test(f)) return true;
  return /\b(stock|reste|rester|combien|dispo|disponible|il en reste|catalogue|liste des|montre|afficher|voir (le |les )?(stock|articles|catalogue|meubles)|how many|remaining|left|available|show (the )?(stock|items|catalogue|catalog))\b/.test(
    f,
  );
}

export function looksLikeSale(text: string): boolean {
  const f = fold(text).replace(/\b(achat|vente|purchase|sale|prix)\s+\d+(?:[.,]\d{1,2})?\b/g, " ");
  if (/\b(vend(?:e|s|ons|ez|u|ue|us|ues)?|vendre|ventes?|cede(?:e|s)?|solde(?:e|s)?)\b/.test(f)) return true;
  if (/\b(sell|sold|selling|invoice|invoiced|cashed)\b/.test(f)) return true;
  if (/\b(facture(?:e|r|s)?|encaisse(?:e|r|s)?)\b/.test(f)) return true;
  if (/\b(sorti|sortie|sorties|outbound)\b/.test(f) && !/\b(entree|entre|achat|achete|bought|purchase)\b/.test(f)) {
    return true;
  }
  if (/\b(j ai vendu|jai vendu|on a vendu|a vendu|i sold|we sold)\b/.test(f)) return true;
  if (/\b(a pris|ont pris|prise par|pris la|pris le|pris une|pris un|emporte(?:e|es)?|took the|took a)\b/.test(f)) {
    return true;
  }
  return false;
}

export function looksLikePurchase(text: string): boolean {
  const f = fold(text);
  return (
    (/\b(achete(?:e|s)?|acheter|achat|achats|recu(?:e|s)?|livre(?:e|s)?|livraison|ramene(?:e)?|bought|buy|purchase[ds]?|received|delivery)\b/.test(
      f,
    ) &&
      !looksLikeSale(text)) ||
    (/\b(entree|entrees|rentre(?:e)?|entre \d|inbound)\b/.test(f) && !looksLikeSale(text) && !looksLikeAddProduct(text))
  );
}

export function looksLikeAddProduct(text: string): boolean {
  const f = fold(text);
  return /\b(ajout|ajoute|ajouter|nouveau (meuble|article|produit|table|chaise)|nouvelle (ref|fiche)|nouvel article|rentre un|rentre une|cree|creer|creation|add (a |an |the )?(item|piece|product|furniture|table|chair|meuble|article)|new (item|piece|product|article|table|chair|meuble)|create (an? )?(item|product|table|chair))\b/.test(
    f,
  );
}

export function looksLikeAddParty(text: string): boolean {
  const f = fold(text);
  return /\b(nouveau client|nouvelle cliente|nouveau fournisseur|ajouter (un |une )?(client|cliente|fournisseur)|new (customer|client|supplier|vendor)|add (a |an )?(customer|client|supplier|vendor))\b/.test(
    f,
  );
}

export function looksLikeUpdate(text: string): boolean {
  const f = fold(text);
  return (
    /\b(change|changer|modifie|modifier|passe(?:r)? (en |au )|statut|status|reserve|restaur|restore)\b/.test(f) ||
    /\b(mets|mettre|set|mark) (le |la |the )?(prix|price|statut|status|stock)\b/.test(f) ||
    /\b(prix de (vente|achat)|selling price|purchase price)\b/.test(f)
  );
}

export function looksLikeAdjust(text: string): boolean {
  const f = fold(text);
  return /\b(inventaire|stock reel|reellement|j en ai compte|j ai compte|corrige(r)? le stock|mettre le stock|stock a \d+|i counted|counted|actual stock|stock is \d+|take inventory|correct the stock)\b/.test(
    f,
  );
}

export function looksLikeReturn(text: string): boolean {
  const f = fold(text);
  return /\b(rendu|rendue|retour|a rendu|ont rendu|retour client|returned|customer return|brought back)\b/.test(f);
}

export function looksLikeLoss(text: string): boolean {
  const f = fold(text);
  return /\b(casse|cassee|perdu|perdue|perte|abime|abimee|broken|damaged|lost|smashed|wrecked)\b/.test(f);
}

export function extractCounted(text: string): number | null {
  const labeled = fold(text).match(
    /\b(?:stock(?: reel)?|inventaire|inventory|compte|comptee|counted|reellement|actual|is|a)\s*(?:de |du |des |at )?(?:est |a |is )?\s*(\d+)\b/,
  );
  if (labeled) {
    const n = Number(labeled[1]);
    if (n >= 0 && n < 500) return n;
  }
  return extractQty(text);
}

export function partyKindFromText(text: string): PartyKind {
  return /\b(fournisseur|supplier|vendor|wholesaler)\b/.test(fold(text)) ? "fournisseur" : "client";
}

export function stripIntent(text: string): string {
  return text
    .replace(
      /\b(peux[- ]?tu|tu peux|vous pouvez|can you|could you|please|s['’ ]?il te plait|stp|svp|noter que|note que|please note that|enregistre[rz]? que|record that)\b/gi,
      " ",
    )
    .replace(/\bj['’]?ai\s+(vendu|vendue|achete|acheté|achetée|sorti|sortie)(?=\s|$)/gi, " ")
    .replace(/\bi\s+(sold|bought|purchased|added)(?=\s|$)/gi, " ")
    .replace(
      /\b(vends|vend|vendre|vendu|vendue|vendus|vendues|vente de|une vente|sell|sold|selling|acheter|achete|achat de|bought|buy|purchase|ajoute|ajouter|ajout|add|nouveau meuble|nouvel article|nouveau produit|new item|new piece|combien de|how many|il reste|stock de|stock du|le stock|change le|changer le|mets le|mettre le|montre|afficher|liste des|voir le|voir les|show|display|left|remaining|available)\b/gi,
      " ",
    )
    .replace(/\bachet[ée]e?s?(?=\s|$|,)/gi, " ")
    .replace(/\d+(?:[.,]\d{1,2})?\s*(?:€|euros?|eur|usd|gbp|\$|£)?/gi, " ")
    .replace(/\b(achat|vente|prix|price|purchase|cost|sale)\b/gi, " ")
    .replace(
      new RegExp(
        `(?:(?:\\b(?:from|to|at|for|chez|pour|client(?:e)?|customer|fournisseur|supplier|vendor)|à|bought from|sold to)\\s+)(?:${COURTESY})?\\s*[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' -]{1,42}`,
        "gi",
      ),
      " ",
    )
    .replace(new RegExp(`\\b(${COURTESY})\\b`, "gi"), " ")
    .replace(/[?!,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(le|la|les|un|une|des|the|a|an)\s+/i, "")
    .trim();
}
