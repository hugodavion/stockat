import { inferWithLocalParse } from "@/lib/assistant/localInfer";
import { pickKnownProduct } from "@/lib/assistant/match";
import { fold } from "@/lib/assistant/normalize";
import {
  type AssistantAction,
  type InferFn,
} from "@/lib/assistant/intent";
import {
  extractAchatVente,
  extractAmounts,
  extractCounted,
  extractPartyName,
  extractPhone,
  extractQty,
  extractStatus,
  extractReference,
  guessCategory,
  looksLikeCancel,
  looksLikeConfirm,
  looksLikeCorrection,
  normalizeReference,
  partyKindFromText,
  stripIntent,
  tidyProductName,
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
import type {
  AssistantDraft,
  AssistantSession,
  AssistantSnapshot,
  PendingWrite,
  ValueOrigin,
} from "@/lib/assistant/types";
import { money, nowIso, qty } from "@/lib/format";
import { STATUS_LABEL } from "@/lib/status";
import { splitMoney } from "@/lib/vat";
import { CATEGORIES, cleanCategory } from "@/lib/categories";
import type { Party, PartyKind, ProductRow, Settings } from "@/lib/types";

export type { AssistantDraft, AssistantSession, AssistantSnapshot, PendingWrite, ValueOrigin };

export type AssistantReply = {
  text: string;
  pending: PendingWrite | null;
  session: AssistantSession;
  confirmable: boolean;
  receiptId?: string;
  suggestions?: string[];
};

export const HELP =
  "Le stock, le journal et le CA restent sur cet ordinateur. Dites une vente, une entrée, un stock, un client, ou le CA. Je relis chaque champ. Rien n'est écrit sans votre oui.";

export const HELP_EXAMPLES = [
  "vends la table 250",
  "sold the table 250",
  "j'ai acheté une table basse kharat à Mme BUIR",
  "I bought a coffee table from Mrs BUIR",
  "il reste des chaises ?",
  "how many chairs left?",
  "Chiffre d'affaires",
];

export function emptySession(): AssistantSession {
  return { pending: null, lastProductId: null, lastParty: null, lastPartyKind: null, draft: null };
}

function rememberedParty(session: AssistantSession, kind: PartyKind): string {
  if (session.lastParty && session.lastPartyKind === kind) return session.lastParty;
  return "";
}

function partyFromPending(pending: PendingWrite): { name: string; kind: PartyKind | null } {
  if ((pending.kind === "sale" || pending.kind === "customerReturn") && pending.party) {
    return { name: pending.party, kind: "client" };
  }
  if (pending.kind === "purchase" && pending.party) {
    return { name: pending.party, kind: "fournisseur" };
  }
  if (pending.kind === "createProduct" && pending.party) {
    const kind =
      pending.partyKind ||
      (pending.movement === "purchase" ? "fournisseur" : pending.movement === "sale" ? "client" : "");
    return kind ? { name: pending.party, kind } : { name: pending.party, kind: null };
  }
  if (pending.kind === "createParty") {
    return { name: pending.name, kind: pending.partyKind };
  }
  return { name: "", kind: null };
}

function helpReply(session: AssistantSession): AssistantReply {
  return {
    text: HELP,
    pending: null,
    session: { ...session, pending: null },
    confirmable: false,
    suggestions: HELP_EXAMPLES,
  };
}

function productLine(row: ProductRow): string {
  return `${row.reference} · ${row.name} · dispo ${qty(row.available)} · ${STATUS_LABEL[row.status]}`;
}

function resolveProduct(query: string, session: AssistantSession, rows: ProductRow[]) {
  const cleaned = stripIntent(query) || query;
  const picked = pickKnownProduct(cleaned, rows);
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
  createHint?: string,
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
  const hint = createHint
    ? `Ajouter ${createHint}, achat 100 vente 250`
    : "Ajouter une table, achat 100 vente 250";
  if (!rows.length) {
    return {
      text: `${question}\nLe catalogue est vide. Donnez le nom du meuble, le prix d'achat et le prix de vente, par exemple : ${hint}.`,
      pending: null,
      session,
      confirmable: false,
      suggestions: [hint, ...HELP_EXAMPLES],
    };
  }
  return {
    text: `${question} Choisissez un article ci-dessous, ou créez-le : ${hint}.`,
    pending: null,
    session,
    confirmable: false,
    suggestions: [...stockSuggestions(rows), hint],
  };
}

function withPending(
  pending: PendingWrite,
  session: AssistantSession,
  rows: ProductRow[],
  parties: Party[],
  settings?: Settings,
): AssistantReply {
  const remembered = partyFromPending(pending);
  const next: AssistantSession = {
    ...session,
    pending,
    draft: null,
    lastProductId: "productId" in pending ? pending.productId : session.lastProductId,
    lastParty: remembered.name || session.lastParty,
    lastPartyKind: remembered.kind || session.lastPartyKind,
  };
  const confirmable =
    pending.kind !== "createProduct" ||
    (Boolean(normalizeReference(pending.reference)) && !referenceTaken(pending.reference, rows));
  return {
    text: describePending(pending, rows, parties, settings),
    pending,
    session: next,
    confirmable,
  };
}

function waiting(session: AssistantSession, rows: ProductRow[], parties: Party[], settings?: Settings): AssistantReply {
  const pending = session.pending;
  if (!pending) {
    return { text: HELP, pending: null, session, confirmable: false };
  }
  return {
    text: `Une ligne est déjà en attente. Je n'ai rien écrit.\nDites oui, non, ou corrigez un détail (prix, quantité, nom). Vous pouvez aussi lancer une autre phrase : la ligne en attente sera abandonnée.\n\n${describePending(pending, rows, parties, settings)}`,
    pending,
    session,
    confirmable: true,
    suggestions: ["oui", "non", ...HELP_EXAMPLES],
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
    const reference = extractReference(text);
    if (reference) {
      next.reference = reference;
      next.referenceOrigin = "phrase";
      changed = true;
    }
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
      next.quantity = qtyRaw;
      if (!next.movement) next.initialStock = qtyRaw;
      next.stockOrigin = "phrase";
      changed = true;
    }
    if (party) {
      next.party = party;
      if (!next.partyKind) {
        next.partyKind = next.movement === "purchase" ? "fournisseur" : next.movement === "sale" ? "client" : "";
      }
      changed = true;
    }
    if (!prices.purchase && !prices.sale && amounts.length >= 2) {
      next.purchasePrice = amounts[0];
      next.salePrice = amounts[1];
      next.purchaseOrigin = "phrase";
      next.saleOrigin = "phrase";
      changed = true;
    } else if (lone) {
      const n = asPrice(lone[1]);
      if (next.purchasePrice <= 0) {
        next.purchasePrice = n;
        next.purchaseOrigin = "phrase";
      } else {
        next.salePrice = n;
        next.saleOrigin = "phrase";
      }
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
    const created = await createProductFromChat({
      name: pending.name,
      purchasePrice: pending.purchasePrice,
      salePrice: pending.salePrice,
      initialStock:
        pending.movement === "purchase" ? 0 : pending.movement === "sale" ? pending.quantity : pending.initialStock,
      category: pending.category,
      reference: pending.reference,
    });
    const partyKind =
      pending.partyKind ||
      (pending.movement === "purchase" ? "fournisseur" : pending.movement === "sale" ? "client" : "");
    if (pending.party && partyKind) {
      await createPartyFromChat({ kind: partyKind, name: pending.party });
    }
    if (pending.movement === "purchase") {
      await recordPurchase({
        productId: created.id,
        quantity: pending.quantity,
        unitPrice: pending.purchasePrice,
        party: pending.party,
        date: pending.date,
      });
    }
    if (pending.movement === "sale") {
      await recordSale({
        productId: created.id,
        quantity: pending.quantity,
        unitPrice: pending.salePrice,
        party: pending.party,
        date: pending.date,
      });
    }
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

async function defaultInfer(
  text: string,
  session: AssistantSession,
  snapshot: AssistantSnapshot,
): Promise<AssistantAction> {
  const parsed = inferWithLocalParse(text, session, snapshot);
  if (parsed.intent !== "chat") return parsed;
  if (typeof window === "undefined" || !window.stockat?.completeLocal) return parsed;
  try {
    const { inferWithBundledLlm } = await import("@/lib/assistant/bundledLlm");
    return inferWithBundledLlm(text, session, snapshot);
  } catch {
    return parsed;
  }
}

function cancelled(session: AssistantSession): AssistantReply {
  return {
    text: "D'accord, je n'ai rien enregistré. Le registre est inchangé.",
    pending: null,
    session: { ...session, pending: null, draft: null, lastParty: null, lastPartyKind: null },
    confirmable: false,
  };
}

function referenceTaken(reference: string, rows: ProductRow[]): boolean {
  const key = normalizeReference(reference).toLocaleLowerCase("fr");
  if (!key) return false;
  return rows.some((row) => normalizeReference(row.reference).toLocaleLowerCase("fr") === key);
}

async function confirmed(session: AssistantSession, rows: ProductRow[]): Promise<AssistantReply> {
  if (!session.pending) {
    return { text: HELP, pending: null, session, confirmable: false };
  }
  if (session.pending.kind === "createProduct") {
    const reference = normalizeReference(session.pending.reference);
    if (!reference) {
      return {
        text: "Il manque la référence. Saisissez-la sur la fiche, ou dites par exemple : référence TBL-012. Rien n'est écrit.",
        pending: session.pending,
        session,
        confirmable: false,
        suggestions: ["référence TBL-012", "non"],
      };
    }
    if (referenceTaken(reference, rows)) {
      return {
        text: `La référence ${reference} est déjà utilisée. Choisissez-en une autre. Rien n'est écrit.`,
        pending: session.pending,
        session,
        confirmable: false,
        suggestions: ["référence TBL-012", "non"],
      };
    }
  }
  const done = await apply(session.pending, rows);
  const pending = session.pending;
  return {
    text: done.text,
    pending: null,
    session: {
      ...session,
      pending: null,
      draft: null,
      lastProductId: "productId" in pending ? pending.productId : session.lastProductId,
      lastParty: partyFromPending(pending).name || session.lastParty,
      lastPartyKind: partyFromPending(pending).kind || session.lastPartyKind,
    },
    confirmable: false,
    receiptId: done.receiptId,
  };
}

function productQuery(action: AssistantAction): string {
  return action.product || action.name || "";
}

function applyActionToPending(action: AssistantAction, pending: PendingWrite): PendingWrite | null {
  const fake = [
    action.quantity != null ? `quantite ${action.quantity}` : "",
    action.unitPrice != null ? `prix ${action.unitPrice}` : "",
    action.party ? `client ${action.party}` : "",
    action.phone ? action.phone : "",
    action.status,
  ]
    .filter(Boolean)
    .join(" ");
  return fake ? amendPending(fake, pending) : null;
}

function joinFr(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} et ${items[items.length - 1]}`;
}

function askDraft(draft: AssistantDraft, session: AssistantSession): AssistantReply {
  const missing: string[] = [];
  if (draft.purchasePrice == null) missing.push("le prix d'achat");
  if (draft.salePrice == null) missing.push("le prix de vente");
  if (!draft.reference.trim()) missing.push("la référence");
  const writes = [
    `une fiche article « ${draft.name} »`,
    draft.movement === "purchase" ? `une entrée au journal (achat, quantité ${draft.quantity})` : "",
    draft.movement === "sale" ? `une sortie au journal (vente, quantité ${draft.quantity})` : "",
    draft.party && (draft.movement === "purchase" || draft.partyKind === "fournisseur")
      ? `une fiche fournisseur « ${draft.party} »`
      : "",
    draft.party && draft.movement === "sale" ? `une fiche client « ${draft.party} »` : "",
  ].filter(Boolean);
  const known = [
    draft.purchasePrice != null ? `Prix d'achat déjà lu : ${money(draft.purchasePrice)}.` : "",
    draft.salePrice != null ? `Prix de vente déjà lu : ${money(draft.salePrice)}.` : "",
    draft.reference.trim() ? `Référence déjà lue : ${normalizeReference(draft.reference)}.` : "",
  ].filter(Boolean);
  const pricesReady = draft.purchasePrice != null && draft.salePrice != null;
  const intro =
    pricesReady && !draft.reference.trim()
      ? `Pour créer « ${draft.name} », il manque la référence. Vous la saisissez vous-même. Rien n'est encore écrit.`
      : draft.movement
        ? `Je ne trouve pas « ${draft.name} » dans le catalogue. Rien n'est encore écrit.`
        : `Pour créer « ${draft.name} », il manque encore des informations. Rien n'est encore écrit.`;
  const examples: string[] = [];
  if (!pricesReady) examples.push("achat 80 vente 220");
  if (!draft.reference.trim()) examples.push("référence TBL-012");
  const text = [
    intro,
    "",
    "D'après votre phrase, il faudra :",
    ...writes.map((item) => `- ${item}`),
    "",
    ...known,
    missing.length
      ? `Il me manque ${joinFr(missing)}. Complétez la fiche à côté, ou dites par exemple : ${examples.join(", ")}.`
      : "",
  ]
    .filter((item) => item !== "")
    .join("\n");
  const suggestions = [...examples];
  if (!pricesReady) suggestions.push("purchase 80 sale 220");
  suggestions.push("non");
  return {
    text,
    pending: null,
    session: {
      ...session,
      pending: null,
      draft,
      lastParty: draft.party || session.lastParty,
      lastPartyKind:
        draft.partyKind === "client" || draft.partyKind === "fournisseur"
          ? draft.partyKind
          : session.lastPartyKind,
    },
    confirmable: false,
    suggestions,
  };
}

type CreateProductWrite = Extract<PendingWrite, { kind: "createProduct" }>;

function pendingFromDraft(draft: AssistantDraft, origin: ValueOrigin = "phrase"): CreateProductWrite {
  const name = tidyProductName(draft.name);
  const category = draft.category || guessCategory(name);
  const quantity = draft.quantity > 0 ? draft.quantity : 1;
  return {
    kind: "createProduct",
    name,
    reference: normalizeReference(draft.reference),
    referenceOrigin: origin,
    purchasePrice: draft.purchasePrice ?? 0,
    salePrice: draft.salePrice ?? 0,
    initialStock: draft.movement === "purchase" ? 0 : quantity,
    category,
    categoryOrigin: origin === "fiche" ? "fiche" : category === "Autre" ? "defaut" : "devine",
    purchaseOrigin: draft.purchasePrice != null ? origin : "defaut",
    saleOrigin: draft.salePrice != null ? origin : "defaut",
    stockOrigin: draft.quantity ? origin : "defaut",
    movement: draft.movement,
    quantity,
    party: draft.party,
    partyKind: draft.partyKind,
    date: nowIso(),
  };
}

function looksLikeDraftFill(text: string): boolean {
  if (extractReference(text)) return true;
  if (looksLikeCorrection(text)) return true;
  if (/^\d/.test(text.trim())) return true;
  const leftover = stripIntent(text);
  if (leftover.length < 3) return true;
  const prices = extractAchatVente(text);
  return prices.purchase != null || prices.sale != null;
}

function fillDraftFromText(text: string, draft: AssistantDraft): { draft: AssistantDraft; changed: boolean } {
  const prices = extractAchatVente(text);
  const amounts = extractAmounts(text);
  const party = extractPartyName(text);
  const qtyRaw = extractQty(text);
  const reference = extractReference(text);
  const next = { ...draft };
  let changed = false;
  if (reference) {
    next.reference = reference;
    changed = true;
  }
  if (prices.purchase != null) {
    next.purchasePrice = prices.purchase;
    changed = true;
  }
  if (prices.sale != null) {
    next.salePrice = prices.sale;
    changed = true;
  }
  if (party) {
    next.party = party;
    changed = true;
  }
  if (qtyRaw != null) {
    next.quantity = qtyRaw;
    changed = true;
  }
  if (!prices.purchase && !prices.sale && amounts.length >= 2) {
    if (next.purchasePrice == null) next.purchasePrice = amounts[0];
    if (next.salePrice == null) next.salePrice = amounts[1];
    changed = true;
  } else if (!prices.purchase && !prices.sale && amounts.length === 1) {
    if (next.purchasePrice == null) {
      next.purchasePrice = amounts[0];
      changed = true;
    } else if (next.salePrice == null) {
      next.salePrice = amounts[0];
      changed = true;
    }
  }
  return { draft: next, changed };
}

function replyFromDraft(
  draft: AssistantDraft,
  session: AssistantSession,
  snapshot: AssistantSnapshot,
): AssistantReply {
  const reference = normalizeReference(draft.reference);
  if (draft.purchasePrice != null && draft.salePrice != null && reference) {
    if (referenceTaken(reference, snapshot.rows)) {
      const blocked = askDraft({ ...draft, reference }, session);
      return {
        ...blocked,
        text: `La référence ${reference} est déjà utilisée. Choisissez-en une autre. Rien n'est écrit.`,
        suggestions: ["référence TBL-012", "non"],
      };
    }
    return withPending(
      pendingFromDraft({ ...draft, reference }),
      session,
      snapshot.rows,
      snapshot.parties,
      snapshot.settings,
    );
  }
  return askDraft(draft, session);
}

export type CreateSheetValues = {
  name: string;
  category: string;
  purchasePrice: number | null;
  salePrice: number | null;
  quantity: number;
  party: string;
  partyKind: PartyKind | "";
  movement: "" | "purchase" | "sale";
  reference: string;
  confirmable: boolean;
};

export type CreateSheetPatch = Partial<{
  name: string;
  category: string;
  purchasePrice: number | null;
  salePrice: number | null;
  quantity: number;
  party: string;
  partyKind: PartyKind | "";
  movement: "" | "purchase" | "sale";
  reference: string;
}>;

export type CreateSheetResult = {
  session: AssistantSession;
  reply: AssistantReply | null;
  replacePending: boolean;
};

export function getCreateSheet(session: AssistantSession): CreateSheetValues | null {
  if (session.pending?.kind === "createProduct") {
    const pending = session.pending;
    return {
      name: pending.name,
      category: pending.category,
      purchasePrice: pending.purchasePrice,
      salePrice: pending.salePrice,
      quantity: pending.quantity,
      party: pending.party,
      partyKind: pending.partyKind,
      movement: pending.movement,
      reference: pending.reference,
      confirmable: true,
    };
  }
  if (!session.draft) return null;
  const draft = session.draft;
  return {
    name: draft.name,
    category: draft.category,
    purchasePrice: draft.purchasePrice,
    salePrice: draft.salePrice,
    quantity: draft.quantity,
    party: draft.party,
    partyKind: draft.partyKind,
    movement: draft.movement,
    reference: draft.reference,
    confirmable: false,
  };
}

function knownCategory(value: string): string {
  // Les categories creees par l'utilisateur sont aussi acceptees.
  return (CATEGORIES as readonly string[]).includes(value) ? value : cleanCategory(value);
}

function draftFromSheet(sheet: CreateSheetValues, patch: CreateSheetPatch): AssistantDraft {
  const name = tidyProductName(patch.name ?? sheet.name) || sheet.name;
  let category = knownCategory(patch.category ?? sheet.category);
  if (!category) category = guessCategory(name);

  let partyKind = patch.partyKind ?? sheet.partyKind;
  const movement = patch.movement ?? sheet.movement;
  if (patch.movement !== undefined && patch.partyKind === undefined) {
    partyKind = movement === "purchase" ? "fournisseur" : movement === "sale" ? "client" : "";
  }

  const quantity = patch.quantity ?? sheet.quantity;
  return {
    name,
    quantity: quantity > 0 ? quantity : 1,
    party: patch.party !== undefined ? patch.party.trim() : sheet.party,
    partyKind,
    movement,
    purchasePrice: patch.purchasePrice !== undefined ? patch.purchasePrice : sheet.purchasePrice,
    salePrice: patch.salePrice !== undefined ? patch.salePrice : sheet.salePrice,
    category,
    reference: normalizeReference(patch.reference !== undefined ? patch.reference : sheet.reference),
  };
}

function isCreateProduct(pending: PendingWrite | null): pending is CreateProductWrite {
  return pending?.kind === "createProduct";
}

export function patchCreateSheet(
  session: AssistantSession,
  patch: CreateSheetPatch,
  snapshot: AssistantSnapshot,
): CreateSheetResult {
  const sheet = getCreateSheet(session);
  if (!sheet) return { session, reply: null, replacePending: false };

  const draft = draftFromSheet(sheet, patch);
  const reference = normalizeReference(draft.reference);
  const wasPending = session.pending?.kind === "createProduct";

  if (draft.purchasePrice != null && draft.salePrice != null && reference && referenceTaken(reference, snapshot.rows)) {
    const blocked = askDraft(draft, session);
    return {
      session: blocked.session,
      reply: {
        ...blocked,
        text: `La référence ${reference} est déjà utilisée. Choisissez-en une autre. Rien n'est écrit.`,
        suggestions: ["référence TBL-012", "non"],
      },
      replacePending: false,
    };
  }

  const ready = draft.purchasePrice != null && draft.salePrice != null && Boolean(reference);

  if (ready) {
    const pending = pendingFromDraft(draft, "fiche");
    const current = session.pending;
    if (isCreateProduct(current)) {
      pending.date = current.date;
      if (patch.reference === undefined) pending.referenceOrigin = current.referenceOrigin;
      if (patch.purchasePrice === undefined) pending.purchaseOrigin = current.purchaseOrigin;
      if (patch.salePrice === undefined) pending.saleOrigin = current.saleOrigin;
      if (patch.category === undefined && patch.name === undefined) {
        pending.categoryOrigin = current.categoryOrigin;
      }
      if (patch.quantity === undefined) pending.stockOrigin = current.stockOrigin;
    }
    const reply = withPending(pending, session, snapshot.rows, snapshot.parties, snapshot.settings);
    return {
      session: reply.session,
      reply,
      replacePending: wasPending,
    };
  }

  const nextSession: AssistantSession = {
    ...session,
    pending: null,
    draft,
    lastParty: draft.party || session.lastParty,
    lastPartyKind:
      draft.partyKind === "client" || draft.partyKind === "fournisseur" ? draft.partyKind : session.lastPartyKind,
  };

  if (wasPending) {
    return { session: nextSession, reply: askDraft(draft, nextSession), replacePending: false };
  }

  return { session: nextSession, reply: null, replacePending: false };
}

function proposeUnknownArticle(
  action: AssistantAction,
  session: AssistantSession,
  snapshot: AssistantSnapshot,
  movement: "purchase" | "sale",
): AssistantReply | null {
  const name = tidyProductName(productQuery(action));
  if (name.length < 3) return null;
  const purchaseRaw = movement === "purchase" ? action.unitPrice ?? action.purchasePrice : action.purchasePrice;
  const saleRaw = movement === "sale" ? action.unitPrice ?? action.salePrice : action.salePrice;
  const draft: AssistantDraft = {
    name,
    quantity: action.quantity && action.quantity > 0 ? action.quantity : 1,
    party: action.party || rememberedParty(session, movement === "purchase" ? "fournisseur" : "client"),
    partyKind: action.partyKind || (movement === "purchase" ? "fournisseur" : "client"),
    movement,
    purchasePrice: purchaseRaw != null && purchaseRaw > 0 ? purchaseRaw : null,
    salePrice: saleRaw != null && saleRaw > 0 ? saleRaw : null,
    category: guessCategory(name),
    reference: "",
  };
  return replyFromDraft(draft, session, snapshot);
}

const WRITE_INTENTS = new Set([
  "sale",
  "purchase",
  "create_product",
  "create_party",
  "adjust",
  "return",
  "loss",
  "update_price",
  "update_status",
]);

const READ_INTENTS = new Set(["stock", "ca", "alerts", "help"]);

function pendingIntent(pending: PendingWrite): string {
  switch (pending.kind) {
    case "sale":
      return "sale";
    case "purchase":
      return "purchase";
    case "createProduct":
      return "create_product";
    case "createParty":
      return "create_party";
    case "adjust":
      return "adjust";
    case "customerReturn":
      return "return";
    case "loss":
      return "loss";
    case "updatePrice":
      return "update_price";
    case "updateStatus":
      return "update_status";
  }
}

function isPriceOnlyReply(text: string): boolean {
  if (looksLikeCorrection(text)) return true;
  if (/^\d/.test(text.trim())) return true;
  return stripIntent(text).length < 3;
}

function isNewWriteCommand(
  action: AssistantAction,
  pending: PendingWrite,
  text: string,
  rows: ProductRow[],
): boolean {
  if (isPriceOnlyReply(text)) return false;
  if (!WRITE_INTENTS.has(action.intent)) return false;
  if (action.intent !== pendingIntent(pending)) return true;
  if (!action.product || action.product.length < 3 || !("productId" in pending)) return false;
  const current = rows.find((row) => row.id === pending.productId);
  if (!current) return true;
  const q = fold(action.product);
  const hay = fold(`${current.reference} ${current.name}`);
  return !hay.includes(q) && !q.includes(fold(current.name));
}

function proposeCreateIfNamed(
  action: AssistantAction,
  session: AssistantSession,
  snapshot: AssistantSnapshot,
): AssistantReply | null {
  const name = tidyProductName(productQuery(action));
  if (name.length < 3) return null;
  return replyFromDraft(
    {
      name,
      quantity: action.counted && action.counted > 0 ? action.counted : action.quantity && action.quantity > 0 ? action.quantity : 1,
      party: action.party || "",
      partyKind: action.partyKind || "",
      movement: "",
      purchasePrice: action.purchasePrice ?? (action.unitPrice && action.unitPrice > 0 ? action.unitPrice : null),
      salePrice: action.salePrice,
      category: guessCategory(name),
      reference: "",
    },
    session,
    snapshot,
  );
}

function realizeAction(
  action: AssistantAction,
  session: AssistantSession,
  snapshot: AssistantSnapshot,
): AssistantReply {
  const { rows, parties, stats, settings } = snapshot;
  const spoken = action.reply;
  const query = productQuery(action);

  if (action.intent === "cancel") return cancelled(session);
  if (action.intent === "help") {
    return spoken ? { ...helpReply(session), text: spoken } : helpReply(session);
  }
  if (action.intent === "chat") {
    return {
      text: spoken || HELP,
      pending: null,
      session: { ...session, pending: null },
      confirmable: false,
      suggestions: HELP_EXAMPLES,
    };
  }
  if (action.intent === "ca") {
    const month = splitMoney(stats.monthRevenue, settings);
    const year = splitMoney(stats.yearRevenue, settings);
    return {
      text:
        spoken ||
        `Lecture seule, rien n'est écrit.\nCe mois : ${money(month.ttc)} TTC (${money(month.ht)} HT, TVA ${money(month.vat)}).\nCette année : ${money(year.ttc)} TTC.\nMarge du mois : ${money(stats.monthMargin)} · ${qty(stats.monthSales)} vente${stats.monthSales > 1 ? "s" : ""}.`,
      pending: null,
      session: { ...session, pending: null },
      confirmable: false,
    };
  }
  if (action.intent === "alerts") {
    const alerts = rows.filter((row) => row.isAlert);
    return {
      text: alerts.length
        ? `Lecture seule. Sous le seuil :\n${alerts.map((row) => `· ${row.reference} · ${row.name} · ${qty(row.available)} / seuil ${qty(row.alertThreshold)}`).join("\n")}`
        : "Lecture seule. Aucun article sous le seuil pour le moment.",
      pending: null,
      session: { ...session, pending: null },
      confirmable: false,
    };
  }
  if (action.intent === "stock") {
    const needle = query || stripIntent(spoken);
    const picked = needle ? pickKnownProduct(needle, rows) : null;
    if (!needle) {
      return {
        text: `Lecture seule. ${qty(stats.piecesInStock)} pièce${stats.piecesInStock > 1 ? "s" : ""} en stock, ${qty(stats.productCount)} références. Valeur ${money(stats.stockValue)}.\nDites le nom d'un meuble pour le détail.`,
        pending: null,
        session: { ...session, pending: null },
        confirmable: false,
        suggestions: stockSuggestions(rows).length ? stockSuggestions(rows) : HELP_EXAMPLES,
      };
    }
    if (Array.isArray(picked)) {
      return {
        text: spoken || askWhich(),
        pending: null,
        session,
        confirmable: false,
        suggestions: articleSuggestions(picked),
      };
    }
    if (!picked) {
      const name = tidyProductName(needle);
      const hint = name.length >= 3 ? `Ajouter ${name}, achat 100 vente 250` : "Ajouter une table, achat 100 vente 250";
      return {
        text:
          spoken ||
          `Je ne trouve pas « ${needle} » dans le catalogue. Rien n'est écrit.\nChoisissez un article, ou créez-le : ${hint}.`,
        pending: null,
        session,
        confirmable: false,
        suggestions: [...stockSuggestions(rows), hint],
      };
    }
    return {
      text: spoken || `Lecture seule.\n${productLine(picked)}\nAchat ${money(picked.purchasePrice)} · vente ${money(picked.salePrice)}`,
      pending: null,
      session: { ...session, pending: null, lastProductId: picked.id },
      confirmable: false,
    };
  }
  if (action.intent === "create_party") {
    const name = action.name || action.party;
    if (!name) {
      return {
        text: spoken || "Quel nom, précisément, pour cette fiche ? Rien n'est écrit tant que ce n'est pas clair.",
        pending: null,
        session,
        confirmable: false,
        suggestions: HELP_EXAMPLES,
      };
    }
    return withPending(
      {
        kind: "createParty",
        partyKind: action.partyKind || partyKindFromText(name),
        name,
        phone: action.phone,
      },
      session,
      rows,
      parties,
      settings,
    );
  }
  if (action.intent === "create_product") {
    const name = action.name || query;
    if (!name || name.length < 3) {
      return {
        text: spoken || "Quel est le nom exact du meuble à ajouter ? Rien n'est écrit tant que le nom n'est pas clair.",
        pending: null,
        session,
        confirmable: false,
        suggestions: HELP_EXAMPLES,
      };
    }
    const purchase = action.purchasePrice ?? action.unitPrice;
    const sale = action.salePrice ?? action.unitPrice;
    return replyFromDraft(
      {
        name: tidyProductName(name),
        quantity: action.quantity && action.quantity > 0 ? action.quantity : 1,
        party: action.party || "",
        partyKind: action.partyKind || "",
        movement: "",
        purchasePrice: purchase ?? null,
        salePrice: sale ?? null,
        category: guessCategory(tidyProductName(name)),
        reference: "",
      },
      session,
      snapshot,
    );
  }

  const picked = query ? resolveProduct(query, session, rows) : resolveProduct(action.reply, session, rows);

  if (action.intent === "adjust") {
    if (!isProductRow(picked)) {
      const created = proposeCreateIfNamed(action, session, snapshot);
      if (created) return created;
      return missingProductReply(
        picked,
        spoken || "Quel article faut-il inventorier ?",
        session,
        rows,
        tidyProductName(query) || undefined,
      );
    }
    if (action.counted == null) {
      return {
        text:
          spoken ||
          `Article retenu : ${picked.reference} · ${picked.name}. Stock actuel ${qty(picked.available)}.\nCombien en avez-vous compté, précisément ? Rien n'est écrit.`,
        pending: null,
        session: { ...session, lastProductId: picked.id },
        confirmable: false,
        suggestions: ["1", "2", "3", "4"],
      };
    }
    return withPending(
      { kind: "adjust", productId: picked.id, counted: action.counted, countedOrigin: "phrase" },
      session,
      rows,
      parties,
      settings,
    );
  }
  if (action.intent === "return") {
    if (!isProductRow(picked)) {
      const created = proposeCreateIfNamed(action, session, snapshot);
      if (created) return created;
      return missingProductReply(
        picked,
        spoken || "Quel article a ete rendu ?",
        session,
        rows,
        tidyProductName(query) || undefined,
      );
    }
    return withPending(
      {
        kind: "customerReturn",
        productId: picked.id,
        quantity: action.quantity ?? 1,
        party: action.party || rememberedParty(session, "client"),
        date: nowIso(),
        quantityOrigin: action.quantity == null ? "defaut" : "phrase",
      },
      session,
      rows,
      parties,
      settings,
    );
  }
  if (action.intent === "loss") {
    if (!isProductRow(picked)) {
      const created = proposeCreateIfNamed(action, session, snapshot);
      if (created) return created;
      return missingProductReply(
        picked,
        spoken || "Quel article est perdu ou casse ?",
        session,
        rows,
        tidyProductName(query) || undefined,
      );
    }
    return withPending(
      {
        kind: "loss",
        productId: picked.id,
        quantity: action.quantity ?? 1,
        date: nowIso(),
        quantityOrigin: action.quantity == null ? "defaut" : "phrase",
      },
      session,
      rows,
      parties,
      settings,
    );
  }
  if (action.intent === "sale") {
    if (!isProductRow(picked)) {
      if (Array.isArray(picked) && picked.length) {
        return missingProductReply(picked, spoken || "Quel article a ete vendu ?", session, rows);
      }
      const proposed = proposeUnknownArticle(action, session, snapshot, "sale");
      if (proposed) return proposed;
      return missingProductReply(
        picked,
        spoken || "Quel article a ete vendu ?",
        session,
        rows,
        tidyProductName(query) || undefined,
      );
    }
    const unitPrice = action.unitPrice ?? action.salePrice ?? picked.salePrice;
    if (unitPrice <= 0) {
      return {
        text: spoken || `Article retenu : ${picked.reference} · ${picked.name}.\nIl me manque le prix de vente. Rien n'est écrit.`,
        pending: null,
        session: { ...session, lastProductId: picked.id },
        confirmable: false,
        suggestions: ["250", "prix 180", ...HELP_EXAMPLES.slice(0, 3)],
      };
    }
    return withPending(
      {
        kind: "sale",
        productId: picked.id,
        quantity: action.quantity ?? 1,
        unitPrice,
        party: action.party || rememberedParty(session, "client"),
        date: nowIso(),
        quantityOrigin: action.quantity == null ? "defaut" : "phrase",
        priceOrigin: action.unitPrice != null || action.salePrice != null ? "phrase" : "fiche",
        dateOrigin: "defaut",
      },
      session,
      rows,
      parties,
      settings,
    );
  }
  if (action.intent === "purchase") {
    if (!isProductRow(picked)) {
      if (Array.isArray(picked) && picked.length) {
        return missingProductReply(picked, spoken || "Quel article entre en stock ?", session, rows);
      }
      const proposed = proposeUnknownArticle(action, session, snapshot, "purchase");
      if (proposed) return proposed;
      return missingProductReply(
        picked,
        spoken || "Quel article entre en stock ?",
        session,
        rows,
        tidyProductName(query) || undefined,
      );
    }
    const unitPrice = action.unitPrice ?? action.purchasePrice ?? picked.purchasePrice;
    if (unitPrice <= 0) {
      return {
        text: spoken || `Article retenu : ${picked.reference} · ${picked.name}.\nIl me manque le prix d'achat. Rien n'est écrit.`,
        pending: null,
        session: { ...session, lastProductId: picked.id },
        confirmable: false,
        suggestions: ["80", "achat 80", ...HELP_EXAMPLES.slice(0, 3)],
      };
    }
    return withPending(
      {
        kind: "purchase",
        productId: picked.id,
        quantity: action.quantity ?? 1,
        unitPrice,
        party: action.party || rememberedParty(session, "fournisseur"),
        date: nowIso(),
        quantityOrigin: action.quantity == null ? "defaut" : "phrase",
        priceOrigin: action.unitPrice != null || action.purchasePrice != null ? "phrase" : "fiche",
        dateOrigin: "defaut",
      },
      session,
      rows,
      parties,
      settings,
    );
  }
  if (action.intent === "update_status" || action.intent === "update_price") {
    if (!isProductRow(picked)) {
      return missingProductReply(
        picked,
        spoken || "Quel article faut-il modifier ?",
        session,
        rows,
        tidyProductName(query) || undefined,
      );
    }
    if (action.status) {
      return withPending(
        { kind: "updateStatus", productId: picked.id, status: action.status },
        session,
        rows,
        parties,
        settings,
      );
    }
    if (action.salePrice != null || action.purchasePrice != null || action.unitPrice != null) {
      return withPending(
        {
          kind: "updatePrice",
          productId: picked.id,
          salePrice: action.salePrice ?? action.unitPrice ?? undefined,
          purchasePrice: action.purchasePrice ?? undefined,
          saleOrigin: action.salePrice != null || action.unitPrice != null ? "phrase" : undefined,
          purchaseOrigin: action.purchasePrice != null ? "phrase" : undefined,
        },
        session,
        rows,
        parties,
        settings,
      );
    }
    return {
      text:
        spoken ||
        `Article retenu : ${picked.reference} · ${picked.name}.\nDites précisément : réservé, en restauration, ou prix de vente 350. Rien n'est écrit.`,
      pending: null,
      session: { ...session, lastProductId: picked.id },
      confirmable: false,
      suggestions: ["réservé", "en restauration", "prix de vente 350", ...HELP_EXAMPLES.slice(0, 3)],
    };
  }

  return {
    text: spoken || `Je n'ai pas compris assez précisément pour proposer une écriture. Rien n'est enregistré.\n\n${HELP}`,
    pending: null,
    session,
    confirmable: false,
    suggestions: HELP_EXAMPLES,
  };
}

export async function handleAssistantTurn(
  raw: string,
  session: AssistantSession,
  snapshot: AssistantSnapshot,
  options?: { infer?: InferFn },
): Promise<AssistantReply> {
  const text = raw.trim();
  const { rows, parties, settings } = snapshot;

  if (!text) {
    return helpReply(session);
  }

  if (session.pending && looksLikeCancel(text)) {
    return cancelled(session);
  }

  if (session.pending && looksLikeConfirm(text)) {
    return confirmed(session, rows);
  }

  if (session.draft && looksLikeCancel(text)) {
    return cancelled(session);
  }

  if (session.draft && !session.pending) {
    if (looksLikeConfirm(text)) {
      return replyFromDraft(session.draft, session, snapshot);
    }
    if (looksLikeDraftFill(text)) {
      const filled = fillDraftFromText(text, session.draft);
      if (filled.changed) {
        return replyFromDraft(filled.draft, session, snapshot);
      }
    }
  }

  let action: AssistantAction;
  try {
    action = await (options?.infer ?? defaultInfer)(text, session, snapshot);
  } catch {
    return {
      text: "Par écrit n'a pas compris cette phrase. Rien n'est écrit. Dites oui, non, ou un exemple ci-dessous.",
      pending: session.pending,
      session,
      confirmable: Boolean(session.pending),
      suggestions: session.pending ? ["oui", "non", ...HELP_EXAMPLES] : HELP_EXAMPLES,
    };
  }

  if (session.pending) {
    if (action.intent === "cancel") return cancelled(session);
    if (action.intent === "confirm") return confirmed(session, rows);
    if (READ_INTENTS.has(action.intent)) {
      const reply = realizeAction(action, { ...session, pending: null }, snapshot);
      return {
        ...reply,
        pending: session.pending,
        confirmable: true,
        session: { ...reply.session, pending: session.pending, draft: session.draft },
        text: `${reply.text}\n\nUne ligne reste en attente. Dites oui, non, ou corrigez-la.`,
        suggestions: ["oui", "non", ...(reply.suggestions ?? [])],
      };
    }
    if (isNewWriteCommand(action, session.pending, text, rows)) {
      const reply = realizeAction(action, { ...session, pending: null, draft: null }, snapshot);
      return {
        ...reply,
        text: `La ligne précédente n'a pas été enregistrée.\n\n${reply.text}`,
      };
    }
    const amended = applyActionToPending(action, session.pending) ?? amendPending(text, session.pending);
    if (amended) {
      if (amended.kind === "createProduct" && referenceTaken(amended.reference, rows)) {
        const reference = normalizeReference(amended.reference);
        return {
          text: `La référence ${reference} est déjà utilisée. Choisissez-en une autre. Rien n'est écrit.`,
          pending: amended,
          session: { ...session, pending: amended },
          confirmable: false,
          suggestions: ["référence TBL-012", "non"],
        };
      }
      return withPending(amended, session, rows, parties, settings);
    }
    return waiting(session, rows, parties, settings);
  }

  if (action.intent === "confirm" || action.intent === "cancel") {
    return helpReply(session);
  }

  return realizeAction(action, session, snapshot);
}
