import { matchParties, pickOneProduct } from "@/lib/assistant/match";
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
  looksLikeCancel,
  looksLikeConfirm,
  looksLikeCorrection,
  looksLikeHelp,
  looksLikeLoss,
  looksLikePurchase,
  looksLikeReturn,
  looksLikeSale,
  looksLikeStock,
  looksLikeUpdate,
  nextReference,
  partyKindFromText,
  stripIntent,
} from "@/lib/assistant/parse";
import { describeApplied, describePending } from "@/lib/assistant/preview";
import {
  createPartyFromChat,
  createProductFromChat,
  patchProduct,
  recordLedger,
  recordPurchase,
  recordSale,
  setProductStatus,
} from "@/lib/assistant/tools";
import type { AssistantSession, PendingWrite, ValueOrigin } from "@/lib/assistant/types";
import { money, nowIso, qty } from "@/lib/format";
import { STATUS_LABEL } from "@/lib/status";
import { splitMoney } from "@/lib/vat";
import type { InventoryStats, Party, ProductRow, Settings } from "@/lib/types";

export type { AssistantSession, PendingWrite, ValueOrigin };

export type AssistantSnapshot = {
  rows: ProductRow[];
  parties: Party[];
  stats: InventoryStats;
  settings?: Settings;
};

export type AssistantReply = {
  text: string;
  pending: PendingWrite | null;
  session: AssistantSession;
  confirmable: boolean;
  receiptId?: string;
  suggestions?: string[];
};

const HELP =
  "Ecrivez comme vous parlez. Une vente, une entree, un stock, un client. Je relis chaque champ. Rien n'est ecrit tant que vous n'avez pas dit oui.";

export function emptySession(): AssistantSession {
  return { pending: null, lastProductId: null, lastParty: null };
}

function productLine(row: ProductRow): string {
  return `${row.reference} · ${row.name} · dispo ${qty(row.available)} · ${STATUS_LABEL[row.status]}`;
}

function resolveProduct(query: string, session: AssistantSession, rows: ProductRow[]) {
  const cleaned = stripIntent(query) || query;
  const picked = pickOneProduct(cleaned, rows);
  if (picked && !Array.isArray(picked)) return picked;
  if (Array.isArray(picked) && picked.length) return picked;
  if (session.lastProductId) {
    const last = rows.find((row) => row.id === session.lastProductId);
    if (last && (!cleaned || cleaned.length < 4)) return last;
  }
  return picked;
}

function askWhich(): string {
  return `Je vois plusieurs articles. Lequel ?`;
}

function articleSuggestions(hits: ProductRow[]): string[] {
  return hits.slice(0, 6).map((row) => row.name);
}

function stockSuggestions(rows: ProductRow[]): string[] {
  const available = rows.filter((row) => row.available > 0);
  const source = available.length ? available : rows;
  return source.slice(0, 6).map((row) => row.name);
}

function isProductRow(value: ProductRow | ProductRow[] | null | undefined): value is ProductRow {
  return Boolean(value) && !Array.isArray(value);
}

function missingProductReply(
  picked: ProductRow | ProductRow[] | null | undefined,
  question: string,
  session: AssistantSession,
  rows: ProductRow[],
): AssistantReply {
  if (Array.isArray(picked) && picked.length) {
    return {
      text: askWhich(),
      pending: null,
      session,
      confirmable: false,
      suggestions: articleSuggestions(picked),
    };
  }
  return {
    text: question,
    pending: null,
    session,
    confirmable: false,
    suggestions: stockSuggestions(rows),
  };
}

function amountsForPrice(text: string, quantity: number | null): number[] {
  const amounts = extractAmounts(text);
  if (quantity == null) return amounts;
  if (amounts[0] === quantity && amounts.length > 1) return amounts.slice(1);
  if (amounts.length === 1 && amounts[0] === quantity && !/€|euros?|eur/i.test(text)) return [];
  return amounts;
}

function withPending(
  pending: PendingWrite,
  session: AssistantSession,
  rows: ProductRow[],
  parties: Party[],
  settings?: Settings,
): AssistantReply {
  const next: AssistantSession = {
    ...session,
    pending,
    lastProductId: "productId" in pending ? pending.productId : session.lastProductId,
    lastParty: "party" in pending && pending.party ? pending.party : session.lastParty,
  };
  return {
    text: describePending(pending, rows, parties, settings),
    pending,
    session: next,
    confirmable: true,
  };
}

function waiting(session: AssistantSession, rows: ProductRow[], parties: Party[], settings?: Settings): AssistantReply {
  const pending = session.pending;
  if (!pending) {
    return { text: HELP, pending: null, session, confirmable: false };
  }
  return {
    text: `Une ligne est déjà en attente. Je n'ai rien écrit.\nDites oui, non, ou corrigez un détail (prix, quantité, nom).\n\n${describePending(pending, rows, parties, settings)}`,
    pending,
    session,
    confirmable: true,
  };
}

function amendPending(text: string, pending: PendingWrite): PendingWrite | null {
  const folded = text.trim().toLowerCase().replace(/'/g, " ");
  const qtyRaw = extractQty(text);
  const party = extractPartyName(text);
  const prices = extractAchatVente(text);
  const amounts = extractAmounts(text);
  const status = extractStatus(text);
  const phone = extractPhone(text);
  const lone = folded.match(/^(\d+(?:[.,]\d{1,2})?)\s*(€|euros?|eur|pieces?|articles?)?$/);
  let changed = false;
  const next = { ...pending } as PendingWrite;

  const asPrice = (raw: string) => Number(raw.replace(",", "."));

  if (next.kind === "sale" || next.kind === "purchase") {
    if (qtyRaw != null) {
      next.quantity = qtyRaw;
      next.quantityOrigin = "phrase";
      changed = true;
    }
    if (party) {
      next.party = party;
      changed = true;
    }
    if (next.kind === "sale" && prices.sale != null) {
      next.unitPrice = prices.sale;
      next.priceOrigin = "phrase";
      changed = true;
    }
    if (next.kind === "purchase" && prices.purchase != null) {
      next.unitPrice = prices.purchase;
      next.priceOrigin = "phrase";
      changed = true;
    }
    if (lone) {
      const n = asPrice(lone[1]);
      const hasEuro = Boolean(lone[2] && /€|euro/.test(lone[2]));
      const isQtyWord = Boolean(lone[2] && /piece|article/.test(lone[2]));
      if (isQtyWord || (!hasEuro && Number.isInteger(n) && n >= 1 && n <= 12)) {
        next.quantity = n;
        next.quantityOrigin = "phrase";
      } else {
        next.unitPrice = n;
        next.priceOrigin = "phrase";
      }
      changed = true;
    } else if (!prices.sale && !prices.purchase && amounts.length === 1 && qtyRaw == null) {
      next.unitPrice = amounts[0];
      next.priceOrigin = "phrase";
      changed = true;
    }
  } else if (next.kind === "createProduct") {
    if (prices.purchase != null) {
      next.purchasePrice = prices.purchase;
      next.purchaseOrigin = "phrase";
      changed = true;
    }
    if (prices.sale != null) {
      next.salePrice = prices.sale;
      next.saleOrigin = "phrase";
      changed = true;
    }
    if (qtyRaw != null) {
      next.initialStock = qtyRaw;
      next.stockOrigin = "phrase";
      changed = true;
    }
    if (lone) {
      const n = asPrice(lone[1]);
      next.salePrice = n;
      next.saleOrigin = "phrase";
      changed = true;
    }
  } else if (next.kind === "updatePrice") {
    if (prices.sale != null) {
      next.salePrice = prices.sale;
      next.saleOrigin = "phrase";
      changed = true;
    }
    if (prices.purchase != null) {
      next.purchasePrice = prices.purchase;
      next.purchaseOrigin = "phrase";
      changed = true;
    }
    if (lone) {
      next.salePrice = asPrice(lone[1]);
      next.saleOrigin = "phrase";
      changed = true;
    }
  } else if (next.kind === "updateStatus" && status) {
    next.status = status;
    changed = true;
  } else if (next.kind === "createParty") {
    if (party) {
      next.name = party;
      changed = true;
    }
    if (phone) {
      next.phone = phone;
      changed = true;
    }
  } else if (next.kind === "adjust") {
    const counted = extractCounted(text);
    if (counted != null) {
      next.counted = counted;
      next.countedOrigin = "phrase";
      changed = true;
    }
  } else if (next.kind === "customerReturn" || next.kind === "loss") {
    if (qtyRaw != null) {
      next.quantity = qtyRaw;
      next.quantityOrigin = "phrase";
      changed = true;
    }
    if (next.kind === "customerReturn" && party) {
      next.party = party;
      changed = true;
    }
  }

  return changed ? next : null;
}

async function apply(
  pending: PendingWrite,
  rows: ProductRow[],
): Promise<{ text: string; receiptId?: string }> {
  if (pending.kind === "sale") {
    const receiptId = await recordSale(pending);
    return { text: describeApplied(pending, rows), receiptId };
  }
  if (pending.kind === "purchase") {
    await recordPurchase(pending);
    return { text: describeApplied(pending, rows) };
  }
  if (pending.kind === "createProduct") {
    await createProductFromChat(pending);
    return { text: describeApplied(pending, rows) };
  }
  if (pending.kind === "updatePrice") {
    await patchProduct(pending.productId, {
      ...(pending.salePrice != null ? { salePrice: pending.salePrice } : {}),
      ...(pending.purchasePrice != null ? { purchasePrice: pending.purchasePrice } : {}),
    });
    return { text: describeApplied(pending, rows) };
  }
  if (pending.kind === "updateStatus") {
    await setProductStatus(pending.productId, pending.status);
    return { text: describeApplied(pending, rows) };
  }
  if (pending.kind === "adjust") {
    const row = rows.find((item) => item.id === pending.productId);
    const delta = pending.counted - (row?.available ?? 0);
    if (delta !== 0) {
      await recordLedger({
        productId: pending.productId,
        type: delta > 0 ? "entree" : "sortie",
        reason: "inventaire",
        quantity: Math.abs(delta),
        unitPrice: 0,
        party: "",
        note: "Correction d'inventaire",
      });
    }
    return { text: describeApplied(pending, rows) };
  }
  if (pending.kind === "customerReturn") {
    await recordLedger({
      productId: pending.productId,
      type: "entree",
      reason: "retour",
      quantity: pending.quantity,
      unitPrice: 0,
      party: pending.party,
      partyKind: "client",
      date: pending.date,
      note: "Retour client",
    });
    return { text: describeApplied(pending, rows) };
  }
  if (pending.kind === "loss") {
    await recordLedger({
      productId: pending.productId,
      type: "sortie",
      reason: "perte",
      quantity: pending.quantity,
      unitPrice: 0,
      party: "",
      date: pending.date,
      note: "Perte / casse",
    });
    return { text: describeApplied(pending, rows) };
  }
  await createPartyFromChat({
    kind: pending.partyKind,
    name: pending.name,
    phone: pending.phone,
  });
  return { text: describeApplied(pending, rows) };
}

export async function handleAssistantTurn(
  raw: string,
  session: AssistantSession,
  snapshot: AssistantSnapshot,
): Promise<AssistantReply> {
  const text = raw.trim();
  const { rows, parties, stats, settings } = snapshot;

  if (!text) {
    return { text: HELP, pending: session.pending, session, confirmable: Boolean(session.pending) };
  }

  if (session.pending && looksLikeCancel(text)) {
    return {
      text: "D'accord, je n'ai rien enregistré. Le registre est inchangé.",
      pending: null,
      session: { ...session, pending: null },
      confirmable: false,
    };
  }

  if (session.pending && looksLikeConfirm(text)) {
    const done = await apply(session.pending, rows);
    const pending = session.pending;
    return {
      text: done.text,
      pending: null,
      session: {
        ...session,
        pending: null,
        lastProductId: "productId" in pending ? pending.productId : session.lastProductId,
        lastParty: "party" in pending && pending.party ? pending.party : session.lastParty,
      },
      confirmable: false,
      receiptId: done.receiptId,
    };
  }

  if (session.pending) {
    if (looksLikeCorrection(text)) {
      const amended = amendPending(text, session.pending);
      if (amended) {
        return withPending(amended, session, rows, parties, settings);
      }
    }
    return waiting(session, rows, parties, settings);
  }

  if (looksLikeHelp(text)) {
    return { text: HELP, pending: null, session: { ...session, pending: null }, confirmable: false };
  }

  if (looksLikeAdjust(text)) {
    const picked = resolveProduct(text, session, rows);
    if (!isProductRow(picked)) {
      return missingProductReply(picked, "Quel article faut-il inventorier ?", session, rows);
    }
    const counted = extractCounted(text);
    if (counted == null) {
      return {
        text: `Article retenu : ${picked.reference} · ${picked.name}. Stock actuel ${qty(picked.available)}.\nCombien en avez-vous compté, précisément ? Rien n'est écrit.`,
        pending: null,
        session: { ...session, lastProductId: picked.id },
        confirmable: false,
      };
    }
    return withPending(
      { kind: "adjust", productId: picked.id, counted, countedOrigin: "phrase" },
      session,
      rows,
      parties,
      settings,
    );
  }

  if (looksLikeReturn(text)) {
    const picked = resolveProduct(text, session, rows);
    if (!isProductRow(picked)) {
      return missingProductReply(picked, "Quel article a ete rendu ?", session, rows);
    }
    return withPending(
      {
        kind: "customerReturn",
        productId: picked.id,
        quantity: extractQty(text) ?? 1,
        party: extractPartyName(text) || session.lastParty || "",
        date: nowIso(),
        quantityOrigin: extractQty(text) == null ? "defaut" : "phrase",
      },
      session,
      rows,
      parties,
      settings,
    );
  }

  if (looksLikeLoss(text) && !looksLikeSale(text)) {
    const picked = resolveProduct(text, session, rows);
    if (!isProductRow(picked)) {
      return missingProductReply(picked, "Quel article est perdu ou casse ?", session, rows);
    }
    return withPending(
      {
        kind: "loss",
        productId: picked.id,
        quantity: extractQty(text) ?? 1,
        date: nowIso(),
        quantityOrigin: extractQty(text) == null ? "defaut" : "phrase",
      },
      session,
      rows,
      parties,
      settings,
    );
  }

  if (looksLikeCa(text) && !looksLikeSale(text) && !looksLikeAddProduct(text)) {
    const month = splitMoney(stats.monthRevenue, settings);
    const year = splitMoney(stats.yearRevenue, settings);
    return {
      text: `Lecture seule, rien n'est écrit.\nCe mois : ${money(month.ttc)} TTC (${money(month.ht)} HT, TVA ${money(month.vat)}).\nCette année : ${money(year.ttc)} TTC.\nMarge du mois : ${money(stats.monthMargin)} · ${qty(stats.monthSales)} vente${stats.monthSales > 1 ? "s" : ""}.`,
      pending: null,
      session: { ...session, pending: null },
      confirmable: false,
    };
  }

  if (looksLikeAlerts(text) && !looksLikeSale(text) && !looksLikeUpdate(text)) {
    const alerts = rows.filter((row) => row.isAlert);
    if (!alerts.length) {
      return {
        text: "Lecture seule. Aucun article sous le seuil pour le moment.",
        pending: null,
        session: { ...session, pending: null },
        confirmable: false,
      };
    }
    return {
      text: `Lecture seule. Sous le seuil :\n${alerts.map((row) => `· ${row.reference} · ${row.name} · ${qty(row.available)} / seuil ${qty(row.alertThreshold)}`).join("\n")}`,
      pending: null,
      session: { ...session, pending: null },
      confirmable: false,
    };
  }

  if (looksLikeStock(text) && !looksLikeSale(text) && !looksLikePurchase(text) && !looksLikeAddProduct(text)) {
    const needle = stripIntent(text);
    const picked = needle ? pickOneProduct(needle, rows) : rows.filter((row) => row.isAlert).slice(0, 8);
    if (!needle) {
      return {
        text: `Lecture seule. ${qty(stats.piecesInStock)} pièce${stats.piecesInStock > 1 ? "s" : ""} en stock, ${qty(stats.productCount)} références. Valeur ${money(stats.stockValue)}.\nDites le nom d'un meuble pour le détail.`,
        pending: null,
        session: { ...session, pending: null },
        confirmable: false,
      };
    }
    if (Array.isArray(picked)) {
      return {
        text: askWhich(),
        pending: null,
        session,
        confirmable: false,
        suggestions: articleSuggestions(picked),
      };
    }
    if (!picked) {
      return {
        text: `Je ne trouve pas « ${needle} » dans le catalogue. Rien n'est écrit.`,
        pending: null,
        session,
        confirmable: false,
      };
    }
    return {
      text: `Lecture seule.\n${productLine(picked)}\nAchat ${money(picked.purchasePrice)} · vente ${money(picked.salePrice)}`,
      pending: null,
      session: { ...session, pending: null, lastProductId: picked.id },
      confirmable: false,
    };
  }

  if (looksLikeAddParty(text)) {
    const name = extractPartyName(text) || stripIntent(text);
    if (!name) {
      return {
        text: "Quel nom, précisément, pour cette fiche ? Rien n'est écrit tant que ce n'est pas clair.",
        pending: null,
        session,
        confirmable: false,
      };
    }
    return withPending(
      {
        kind: "createParty",
        partyKind: partyKindFromText(text),
        name,
        phone: extractPhone(text),
      },
      session,
      rows,
      parties,
      settings,
    );
  }

  if (looksLikeAddProduct(text)) {
    const name = stripIntent(text) || text.replace(/ajoute(r|z)?/i, "").trim();
    if (!name || name.length < 3) {
      return {
        text: "Quel est le nom exact du meuble à ajouter ? Rien n'est écrit tant que le nom n'est pas clair.",
        pending: null,
        session,
        confirmable: false,
      };
    }
    const prices = extractAchatVente(text);
    const amounts = extractAmounts(text);
    const purchase = prices.purchase ?? amounts[0];
    const sale = prices.sale ?? amounts[1] ?? amounts[0];
    if (purchase == null || sale == null) {
      return {
        text: `Pour créer « ${name} », donnez le prix d'achat et le prix de vente. Rien n'est écrit.`,
        pending: null,
        session,
        confirmable: false,
      };
    }
    const category = guessCategory(name);
    const qtyRaw = extractQty(text);
    return withPending(
      {
        kind: "createProduct",
        name,
        reference: nextReference(
          category,
          rows.map((row) => row.reference),
        ),
        purchasePrice: purchase,
        salePrice: sale,
        initialStock: qtyRaw ?? 1,
        category,
        categoryOrigin: category === "Autre" ? "defaut" : "devine",
        purchaseOrigin: prices.purchase != null || amounts[0] != null ? "phrase" : "defaut",
        saleOrigin: prices.sale != null || amounts[1] != null || amounts[0] != null ? "phrase" : "defaut",
        stockOrigin: qtyRaw == null ? "defaut" : "phrase",
      },
      session,
      rows,
      parties,
      settings,
    );
  }

  if (looksLikeSale(text)) {
    const picked = resolveProduct(text, session, rows);
    if (!isProductRow(picked)) {
      return missingProductReply(picked, "Quel article a ete vendu ?", session, rows);
    }
    const qtyRaw = extractQty(text);
    const prices = extractAchatVente(text);
    const amounts = amountsForPrice(text, qtyRaw);
    const fromPhrase = prices.sale ?? (amounts.length ? amounts[amounts.length - 1] : undefined);
    const unitPrice = fromPhrase ?? picked.salePrice;
    if (unitPrice <= 0) {
      return {
        text: `Article retenu : ${picked.reference} · ${picked.name}.\nIl me manque le prix de vente. Rien n'est écrit.`,
        pending: null,
        session: { ...session, lastProductId: picked.id },
        confirmable: false,
      };
    }
    const party = extractPartyName(text) || session.lastParty || "";
    return withPending(
      {
        kind: "sale",
        productId: picked.id,
        quantity: qtyRaw ?? 1,
        unitPrice,
        party,
        date: nowIso(),
        quantityOrigin: qtyRaw == null ? "defaut" : "phrase",
        priceOrigin: fromPhrase != null ? "phrase" : "fiche",
        dateOrigin: "defaut",
      },
      session,
      rows,
      parties,
      settings,
    );
  }

  if (looksLikePurchase(text)) {
    const picked = resolveProduct(text, session, rows);
    if (!isProductRow(picked)) {
      return missingProductReply(picked, "Quel article entre en stock ?", session, rows);
    }
    const qtyRaw = extractQty(text);
    const prices = extractAchatVente(text);
    const amounts = amountsForPrice(text, qtyRaw);
    const fromPhrase = prices.purchase ?? (amounts.length ? amounts[amounts.length - 1] : undefined);
    const unitPrice = fromPhrase ?? picked.purchasePrice;
    if (unitPrice <= 0) {
      return {
        text: `Article retenu : ${picked.reference} · ${picked.name}.\nIl me manque le prix d'achat. Rien n'est écrit.`,
        pending: null,
        session: { ...session, lastProductId: picked.id },
        confirmable: false,
      };
    }
    const party = extractPartyName(text) || session.lastParty || "";
    return withPending(
      {
        kind: "purchase",
        productId: picked.id,
        quantity: qtyRaw ?? 1,
        unitPrice,
        party,
        date: nowIso(),
        quantityOrigin: qtyRaw == null ? "defaut" : "phrase",
        priceOrigin: fromPhrase != null ? "phrase" : "fiche",
        dateOrigin: "defaut",
      },
      session,
      rows,
      parties,
      settings,
    );
  }

  if (looksLikeUpdate(text)) {
    const picked = resolveProduct(text, session, rows);
    if (!isProductRow(picked)) {
      return missingProductReply(picked, "Quel article faut-il modifier ?", session, rows);
    }
    const status = extractStatus(text);
    const prices = extractAchatVente(text);
    const amounts = extractAmounts(text);
    if (status) {
      return withPending(
        { kind: "updateStatus", productId: picked.id, status },
        session,
        rows,
        parties,
        settings,
      );
    }
    if (prices.sale != null || prices.purchase != null || amounts.length) {
      return withPending(
        {
          kind: "updatePrice",
          productId: picked.id,
          salePrice: prices.sale ?? (prices.purchase == null ? amounts[0] : undefined),
          purchasePrice: prices.purchase,
          saleOrigin: prices.sale != null || (prices.purchase == null && amounts[0] != null) ? "phrase" : undefined,
          purchaseOrigin: prices.purchase != null ? "phrase" : undefined,
        },
        session,
        rows,
        parties,
        settings,
      );
    }
    return {
      text: `Article retenu : ${picked.reference} · ${picked.name}.\nDites précisément : réservé, en restauration, ou prix de vente 350. Rien n'est écrit.`,
      pending: null,
      session: { ...session, lastProductId: picked.id },
      confirmable: false,
    };
  }

  const maybeProduct = pickOneProduct(text, rows);
  if (maybeProduct && !Array.isArray(maybeProduct)) {
    return {
      text: `Lecture seule.\n${productLine(maybeProduct)}\nAchat ${money(maybeProduct.purchasePrice)} · vente ${money(maybeProduct.salePrice)}`,
      pending: null,
      session: { ...session, pending: null, lastProductId: maybeProduct.id },
      confirmable: false,
    };
  }
  if (Array.isArray(maybeProduct) && maybeProduct.length) {
    return {
      text: askWhich(),
      pending: null,
      session,
      confirmable: false,
      suggestions: articleSuggestions(maybeProduct),
    };
  }

  const maybeParty = matchParties(text, parties);
  if (maybeParty.length === 1) {
    const party = maybeParty[0];
    return {
      text: `Lecture seule.\n${party.kind === "client" ? "Client" : "Fournisseur"} ${party.name}${party.phone ? ` · ${party.phone}` : ""}${party.address ? `\n${party.address}` : ""}`,
      pending: null,
      session: { ...session, pending: null, lastParty: party.name },
      confirmable: false,
    };
  }

  return {
    text: `Je n'ai pas compris assez précisément pour proposer une écriture. Rien n'est enregistré.\n\n${HELP}`,
    pending: null,
    session,
    confirmable: false,
  };
}
