import { emptyAction, type AssistantAction } from "@/lib/assistant/intent";
import { pickKnownProduct } from "@/lib/assistant/match";
import { fold } from "@/lib/assistant/normalize";
import {
  extractAchatVente,
  extractAmounts,
  extractCounted,
  extractPartyName,
  extractPhone,
  extractQty,
  extractStatus,
  guessCategory,
  looksLikeAddParty,
  looksLikeAddProduct,
  looksLikeAdjust,
  looksLikeAlerts,
  looksLikeCa,
  looksLikeGreeting,
  looksLikeHelp,
  looksLikeLoss,
  looksLikePurchase,
  looksLikeReturn,
  looksLikeSale,
  looksLikeStock,
  looksLikeUpdate,
  partyKindFromText,
  stripIntent,
} from "@/lib/assistant/parse";
import type { AssistantSession, AssistantSnapshot } from "@/lib/assistant/types";
import type { ProductRow } from "@/lib/types";

function euroAmounts(text: string): number[] {
  const out: number[] = [];
  const re = /(\d+(?:[.,]\d{1,2})?)\s*(?:€|euros?\b|eur\b|\be\b)/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const n = Number(match[1].replace(",", "."));
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

function isQty(value: number, qty: number | null): boolean {
  return qty != null && value === qty;
}

function unitPrice(text: string, qty: number | null, prefer: "sale" | "purchase"): number | null {
  const labeled = extractAchatVente(text);
  if (prefer === "sale" && labeled.sale != null && !isQty(labeled.sale, qty)) return labeled.sale;
  if (prefer === "purchase" && labeled.purchase != null && !isQty(labeled.purchase, qty)) {
    return labeled.purchase;
  }
  if (labeled.sale != null && !isQty(labeled.sale, qty)) return labeled.sale;
  if (labeled.purchase != null && !isQty(labeled.purchase, qty)) return labeled.purchase;
  const euros = euroAmounts(text);
  if (euros.length) return euros[euros.length - 1];
  const amounts = extractAmounts(text);
  if (!amounts.length) return null;
  if (qty != null) {
    const others = amounts.filter((n) => n !== qty);
    if (others.length) return others[others.length - 1];
  }
  const last = amounts[amounts.length - 1];
  return last;
}

function productQuery(text: string, rows: ProductRow[]): string {
  const stripped = stripIntent(text);
  if (!rows.length) return stripped;
  const fromStrip = pickKnownProduct(stripped, rows);
  if (fromStrip && !Array.isArray(fromStrip)) return fromStrip.name;
  const fromFull = pickKnownProduct(text, rows);
  if (fromFull && !Array.isArray(fromFull)) return fromFull.name;
  const folded = fold(text);
  let best = "";
  for (const row of rows) {
    const name = fold(row.name);
    if (name.length >= 5 && folded.includes(name) && name.length > fold(best).length) {
      best = row.name;
    }
  }
  if (best) return best;
  return stripped;
}

function catalogHit(query: string, rows: ProductRow[]): boolean {
  if (!query || !rows.length) return false;
  return pickKnownProduct(query, rows) != null;
}

export function inferWithLocalParse(
  text: string,
  _session?: AssistantSession,
  snapshot?: AssistantSnapshot,
): AssistantAction {
  const rows = snapshot?.rows ?? [];
  const qty = extractQty(text);
  const party = extractPartyName(text);
  const phone = extractPhone(text);
  const prices = extractAchatVente(text);
  const product = productQuery(text, rows);
  const priceSale = unitPrice(text, qty, "sale");
  const pricePurchase = unitPrice(text, qty, "purchase");

  if (looksLikeGreeting(text)) return emptyAction({ intent: "help" });
  if (looksLikeCa(text)) return emptyAction({ intent: "ca" });
  if (looksLikeAlerts(text)) return emptyAction({ intent: "alerts" });
  if (looksLikeAdjust(text)) {
    return emptyAction({
      intent: "adjust",
      product,
      counted: extractCounted(text),
    });
  }
  if (looksLikeReturn(text)) {
    return emptyAction({
      intent: "return",
      product,
      quantity: qty,
      party,
    });
  }
  if (looksLikeLoss(text)) {
    return emptyAction({ intent: "loss", product, quantity: qty });
  }
  if (looksLikeAddParty(text)) {
    return emptyAction({
      intent: "create_party",
      name: party || product,
      party,
      phone,
      partyKind: partyKindFromText(text),
    });
  }
  if (looksLikeAddProduct(text)) {
    return emptyAction({
      intent: "create_product",
      name: product,
      product,
      quantity: qty,
      purchasePrice: prices.purchase ?? null,
      salePrice: prices.sale ?? null,
    });
  }
  if (looksLikeUpdate(text)) {
    const status = extractStatus(text);
    if (status) {
      return emptyAction({ intent: "update_status", product, status });
    }
    return emptyAction({
      intent: "update_price",
      product,
      salePrice: prices.sale ?? priceSale,
      purchasePrice: prices.purchase ?? null,
    });
  }
  if (looksLikeSale(text)) {
    return emptyAction({
      intent: "sale",
      product,
      quantity: qty,
      unitPrice: priceSale,
      purchasePrice: prices.purchase ?? null,
      salePrice: prices.sale ?? priceSale,
      party,
      partyKind: party ? "client" : "",
    });
  }
  if (looksLikePurchase(text)) {
    return emptyAction({
      intent: "purchase",
      product,
      quantity: qty,
      unitPrice: pricePurchase,
      purchasePrice: prices.purchase ?? pricePurchase,
      salePrice: prices.sale ?? null,
      party,
      partyKind: party ? "fournisseur" : "",
    });
  }
  if (looksLikeStock(text)) {
    return emptyAction({ intent: "stock", product });
  }
  if (catalogHit(product, rows) && priceSale != null && priceSale >= 10) {
    return emptyAction({
      intent: "sale",
      product,
      quantity: qty,
      unitPrice: priceSale,
      party,
    });
  }
  if (catalogHit(product, rows)) {
    return emptyAction({ intent: "stock", product });
  }
  if (looksLikeHelp(text)) return emptyAction({ intent: "help" });

  const leftover = stripIntent(text);
  const leftoverLooksLikeFurniture = leftover.length >= 3 && guessCategory(leftover) !== "Autre";
  if (leftoverLooksLikeFurniture || (leftover.length >= 3 && catalogHit(leftover, rows))) {
    const amounts = extractAmounts(text);
    if (amounts.some((n) => n >= 10)) {
      return emptyAction({
        intent: "sale",
        product: leftover,
        quantity: qty,
        unitPrice: priceSale,
        party,
        partyKind: party ? "client" : "",
      });
    }
    return emptyAction({ intent: "stock", product: leftover });
  }

  return emptyAction({
    intent: "help",
    reply: "",
  });
}
