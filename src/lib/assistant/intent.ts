import type { AssistantSession, AssistantSnapshot } from "@/lib/assistant/types";
import type { PartyKind, ProductStatus } from "@/lib/types";

export const ASSISTANT_INTENTS = [
  "sale",
  "purchase",
  "stock",
  "alerts",
  "ca",
  "create_product",
  "create_party",
  "update_price",
  "update_status",
  "adjust",
  "return",
  "loss",
  "help",
  "chat",
  "confirm",
  "cancel",
] as const;

export type AssistantIntent = (typeof ASSISTANT_INTENTS)[number];

export type AssistantAction = {
  intent: AssistantIntent;
  product: string;
  quantity: number | null;
  unitPrice: number | null;
  purchasePrice: number | null;
  salePrice: number | null;
  counted: number | null;
  party: string;
  phone: string;
  partyKind: PartyKind | "";
  status: ProductStatus | "";
  name: string;
  reply: string;
};

export const ACTION_JSON_SCHEMA = {
  name: "stockat_action",
  strict: true,
  schema: {
    type: "object",
    properties: {
      intent: { type: "string", enum: [...ASSISTANT_INTENTS] },
      product: { type: "string" },
      quantity: { type: ["number", "null"] },
      unitPrice: { type: ["number", "null"] },
      purchasePrice: { type: ["number", "null"] },
      salePrice: { type: ["number", "null"] },
      counted: { type: ["number", "null"] },
      party: { type: "string" },
      phone: { type: "string" },
      partyKind: { type: "string", enum: ["client", "fournisseur", ""] },
      status: { type: "string", enum: ["en_stock", "reserve", "restauration", "vendu", ""] },
      name: { type: "string" },
      reply: { type: "string" },
    },
    required: [
      "intent",
      "product",
      "quantity",
      "unitPrice",
      "purchasePrice",
      "salePrice",
      "counted",
      "party",
      "phone",
      "partyKind",
      "status",
      "name",
      "reply",
    ],
    additionalProperties: false,
  },
} as const;

const INTENT_SET = new Set<string>(ASSISTANT_INTENTS);

export function emptyAction(partial: Partial<AssistantAction> = {}): AssistantAction {
  return {
    intent: "chat",
    product: "",
    quantity: null,
    unitPrice: null,
    purchasePrice: null,
    salePrice: null,
    counted: null,
    party: "",
    phone: "",
    partyKind: "",
    status: "",
    name: "",
    reply: "",
    ...partial,
  };
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value.replace(",", "."));
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function extractJsonObject(raw: string): string | null {
  const start = raw.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < raw.length; i += 1) {
    const char = raw[i];
    if (inString) {
      if (escape) escape = false;
      else if (char === "\\") escape = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return raw.slice(start, i + 1);
    }
  }
  return null;
}

export function parseAssistantAction(raw: string): AssistantAction | null {
  const json = extractJsonObject(raw);
  if (!json) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const data = parsed as Record<string, unknown>;
  const intent = asText(data.intent);
  if (!INTENT_SET.has(intent)) return null;
  const partyKind = asText(data.partyKind);
  const status = asText(data.status);
  return {
    intent: intent as AssistantIntent,
    product: asText(data.product),
    quantity: asNumber(data.quantity),
    unitPrice: asNumber(data.unitPrice),
    purchasePrice: asNumber(data.purchasePrice),
    salePrice: asNumber(data.salePrice),
    counted: asNumber(data.counted),
    party: asText(data.party),
    phone: asText(data.phone),
    partyKind: partyKind === "client" || partyKind === "fournisseur" ? partyKind : "",
    status:
      status === "en_stock" || status === "reserve" || status === "restauration" || status === "vendu"
        ? status
        : "",
    name: asText(data.name),
    reply: asText(data.reply),
  };
}

const CATALOG_STOP = new Set([
  "vendu",
  "vendue",
  "vendus",
  "achete",
  "acheter",
  "achat",
  "stock",
  "ajouter",
  "chiffre",
  "affaires",
  "client",
  "prix",
  "euro",
  "euros",
  "piece",
  "pieces",
  "article",
  "pour",
  "dans",
  "avec",
]);

export function compactCatalog(snapshot: AssistantSnapshot, query: string): string {
  const needle = query.trim().toLowerCase();
  const tokens = needle
    .split(/\s+/)
    .map((item) => item.replace(/[^a-z0-9àâäéèêëïîôùûüç-]/gi, ""))
    .filter((item) => item.length > 2 && !CATALOG_STOP.has(item));
  const scored = snapshot.rows.map((row) => {
    const hay = `${row.reference} ${row.name} ${row.category}`.toLowerCase();
    let score = 0;
    if (needle && hay.includes(needle)) score += 20;
    for (const token of tokens) {
      if (hay.includes(token)) score += 8;
    }
    if (row.isAlert) score += 1;
    return { row, score };
  });
  scored.sort((a, b) => b.score - a.score);
  const picked = (scored[0]?.score ? scored.filter((item) => item.score > 0) : scored).slice(0, 6);
  if (!picked.length) return "(vide)";
  return picked
    .map(
      ({ row }) =>
        `${row.reference}|${row.name}|stk ${row.available}|a ${row.purchasePrice}|v ${row.salePrice}`,
    )
    .join("\n");
}

export function buildSystemPrompt(snapshot: AssistantSnapshot, session: AssistantSession, query: string): string {
  const parties = snapshot.parties
    .slice(0, 4)
    .map((party) => `${party.kind}:${party.name}`)
    .join(", ");
  const pending = session.pending ? session.pending.kind : "aucune";
  return `Scribe Stockat. JSON compact uniquement, rien d'autre. Tu n'enregistres rien.
intent: sale,purchase,stock,alerts,ca,create_product,create_party,update_price,update_status,adjust,return,loss,help,chat
Champs utiles seulement: product,quantity,unitPrice,purchasePrice,salePrice,counted,party,phone,partyKind,status,name,reply
Exemple: {"intent":"sale","product":"table","quantity":1,"unitPrice":250,"reply":"Vente proposee."}
Catalogue:
${compactCatalog(snapshot, query)}
Carnet: ${parties || "(vide)"}
Attente: ${pending}`;
}

export type InferFn = (
  text: string,
  session: AssistantSession,
  snapshot: AssistantSnapshot,
) => Promise<AssistantAction>;
