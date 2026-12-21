import { isDayClosed } from "@/lib/closures";
import { bumpInventory, db } from "@/lib/db";
import { bumpLanRefresh, isLanClient, lanRpc } from "@/lib/lanClient";
import { nowIso } from "@/lib/format";
import { loadPhoto, photoIdsOf } from "@/lib/photos";
import { rayonOf } from "@/lib/rayons";
import { localDay } from "@/lib/receiptsBook";
import { saveReservation } from "@/lib/reservations";
import { findOrCreateWebClient, saveSale, type WebCustomerInput } from "@/lib/sales";
import { buildRows } from "@/lib/stock";
import { productPriceSettings, splitMoney } from "@/lib/vat";
import type {
  DeliveryStatus,
  Movement,
  PaymentMethod,
  Product,
  ProductStatus,
  Reservation,
  Settings,
  WebOrder,
  WebOrderKind,
} from "@/lib/types";

export const PROTOCOL_VERSION = 1;

const PAYMENT_METHODS = new Set<PaymentMethod>([
  "non_renseigne",
  "especes",
  "carte",
  "virement",
  "cheque",
  "autre",
]);

const DELIVERY_STATUSES = new Set<DeliveryStatus>([
  "non_requise",
  "a_planifier",
  "planifiee",
  "livree",
  "annulee",
]);

export type CatalogItemSnapshot = {
  id: string;
  reference: string;
  name: string;
  description: string;
  category: string;
  rayon: string;
  salePriceCents: number;
  available: number;
  reserved: number;
  sellable: number;
  status: ProductStatus;
  photoIds: string[];
  dimensions: {
    widthCm: number | null;
    heightCm: number | null;
    depthCm: number | null;
    lengthCm: number | null;
    diameterCm: number | null;
  };
  material: string;
  era: string;
  style: string;
  condition: string;
  customFields: Record<string, string>;
  updatedAt: string;
};

export type CatalogSnapshot = {
  protocolVersion: typeof PROTOCOL_VERSION;
  syncedAt: string;
  currency: "EUR";
  pricesAreTtc: true;
  items: CatalogItemSnapshot[];
};

export type ParsedWebOrderLine = {
  productId: string;
  quantity: number;
  unitPriceCents: number;
};

export type ParsedWebSaleOrder = {
  externalOrderId: string;
  kind: "sale";
  createdAt: string;
  customer: WebCustomerInput;
  lines: ParsedWebOrderLine[];
  payment: { method: PaymentMethod; reference: string };
  delivery: { status: DeliveryStatus; address: string; feeCents: number; note: string };
  note: string;
  raw: unknown;
};

export type ParsedWebReservationOrder = {
  externalOrderId: string;
  kind: "reservation";
  createdAt: string;
  expiresAt: string;
  customer: WebCustomerInput;
  line: ParsedWebOrderLine;
  deposit: { amountCents: number; method: PaymentMethod; reference: string };
  note: string;
  raw: unknown;
};

export type ParsedWebOrder = ParsedWebSaleOrder | ParsedWebReservationOrder;

export type WebSyncStatusResponse = {
  ok: boolean;
  protocolVersion?: number;
  siteName?: string;
  knownPhotoIds?: string[];
};

export type WebSyncTransport = {
  status: () => Promise<WebSyncStatusResponse>;
  fetchOrders: () => Promise<{ orders: unknown[] }>;
  uploadPhoto: (input: { photoId: string; productId: string; dataUrl: string }) => Promise<void>;
  pushCatalog: (catalog: CatalogSnapshot) => Promise<{ ok: boolean; syncedCount?: number }>;
  ackOrder: (externalOrderId: string, body: Record<string, unknown>) => Promise<void>;
};

export type ImportWebOrderResult = {
  outcome: "imported" | "already_imported" | "conflict" | "dismissed";
  externalOrderId: string;
  kind: WebOrderKind;
  localId?: string;
  receiptNumber?: string;
  errorMessage?: string;
};

export type WebSyncCycleResult = {
  skipped?: boolean;
  imported: number;
  alreadyImported: number;
  conflicts: number;
  photosUploaded: number;
  catalogCount: number;
  syncedAt: string;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asNonEmptyString(value: unknown, max = 500): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

function asPaymentMethod(value: unknown): PaymentMethod {
  return PAYMENT_METHODS.has(value as PaymentMethod) ? (value as PaymentMethod) : "autre";
}

function asDeliveryStatus(value: unknown): DeliveryStatus {
  return DELIVERY_STATUSES.has(value as DeliveryStatus) ? (value as DeliveryStatus) : "non_requise";
}

function parseLine(raw: unknown): ParsedWebOrderLine {
  if (!isObject(raw)) throw new Error("Ligne de commande invalide.");
  const productId = asNonEmptyString(raw.productId, 200);
  if (!productId) throw new Error("Identifiant article manquant.");
  if (!Number.isSafeInteger(raw.quantity) || (raw.quantity as number) <= 0) {
    throw new Error("Quantité invalide.");
  }
  if (!Number.isSafeInteger(raw.unitPriceCents) || (raw.unitPriceCents as number) <= 0) {
    throw new Error("Prix unitaire TTC invalide.");
  }
  return {
    productId,
    quantity: raw.quantity as number,
    unitPriceCents: raw.unitPriceCents as number,
  };
}

function parseCustomer(raw: unknown): WebCustomerInput {
  if (!isObject(raw)) return { name: "" };
  return {
    name: asNonEmptyString(raw.name, 300),
    email: asNonEmptyString(raw.email, 300),
    phone: asNonEmptyString(raw.phone, 100),
    address: asNonEmptyString(raw.address, 600),
  };
}

function customFieldsForCatalog(product: Product, settings?: Settings | null): Record<string, string> {
  if (!product.extra || !Object.keys(product.extra).length) return {};
  const labels = new Map((settings?.customFields ?? []).map((field) => [field.id, field.label]));
  const out: Record<string, string> = {};
  for (const [id, value] of Object.entries(product.extra)) {
    const trimmed = typeof value === "string" ? value.trim() : "";
    if (!trimmed) continue;
    out[labels.get(id) ?? id] = trimmed;
  }
  return out;
}

/**
 * Builds the public catalog snapshot pushed to the connected website.
 * Always exports TTC prices (converted per article when the shop enters HT).
 * Uses a strict allowlist so internal costs, supplier data, and private notes never leave Stockat.
 */
export function buildCatalogSnapshot(input: {
  products: Product[];
  movements: Movement[];
  reservations: Reservation[];
  settings?: Settings | null;
  syncedAt?: string;
}): CatalogSnapshot {
  const rows = buildRows(input.products, input.movements, false, input.reservations);
  const items: CatalogItemSnapshot[] = [];
  for (const row of rows) {
    if (row.webPublished !== true || row.archived === 1) continue;
    if (!Number.isFinite(row.salePrice) || row.salePrice <= 0) continue;
    const ttcPrice = splitMoney(row.salePrice, productPriceSettings(row, input.settings)).ttc;
    const salePriceCents = Math.round(ttcPrice * 100);
    if (!Number.isSafeInteger(salePriceCents) || salePriceCents <= 0) continue;
    const sellable = row.status === "restauration" ? 0 : Math.max(0, row.sellable ?? row.available);
    items.push({
      id: row.id,
      reference: row.reference,
      name: row.name,
      description: row.description ?? "",
      category: row.category ?? "",
      rayon: rayonOf(row.category, input.settings),
      salePriceCents,
      available: Math.max(0, row.available),
      reserved: Math.max(0, row.reservedQuantity ?? 0),
      sellable,
      status: row.status,
      photoIds: photoIdsOf(row),
      dimensions: {
        widthCm: row.widthCm ?? null,
        heightCm: row.heightCm ?? null,
        depthCm: row.depthCm ?? null,
        lengthCm: row.lengthCm ?? null,
        diameterCm: row.diameterCm ?? null,
      },
      material: row.material ?? "",
      era: row.era ?? "",
      style: row.style ?? "",
      condition: row.condition ?? "non_renseigne",
      customFields: customFieldsForCatalog(row, input.settings),
      updatedAt: row.updatedAt,
    });
  }
  return {
    protocolVersion: PROTOCOL_VERSION,
    syncedAt: input.syncedAt ?? nowIso(),
    currency: "EUR",
    pricesAreTtc: true,
    items,
  };
}

/** Validates an untrusted web order payload from `GET /orders?status=pending`. */
export function parseWebOrder(raw: unknown): ParsedWebOrder {
  if (!isObject(raw)) throw new Error("Commande web invalide.");
  const externalOrderId = asNonEmptyString(raw.externalOrderId, 300);
  if (!externalOrderId) throw new Error("Identifiant de commande externe manquant.");
  const createdAt = asNonEmptyString(raw.createdAt, 100);
  if (!createdAt || Number.isNaN(new Date(createdAt).getTime())) {
    throw new Error("Date de commande web invalide.");
  }
  const customer = parseCustomer(raw.customer);
  const note = asNonEmptyString(raw.note, 2_000);

  if (raw.kind === "sale") {
    if (!Array.isArray(raw.lines) || !raw.lines.length) {
      throw new Error("La vente web ne contient aucune ligne.");
    }
    const paymentRaw = isObject(raw.payment) ? raw.payment : {};
    const deliveryRaw = isObject(raw.delivery) ? raw.delivery : {};
    const feeCents = deliveryRaw.feeCents ?? 0;
    if (!Number.isSafeInteger(feeCents) || (feeCents as number) < 0) {
      throw new Error("Frais de livraison invalides.");
    }
    return {
      externalOrderId,
      kind: "sale",
      createdAt,
      customer,
      lines: raw.lines.map(parseLine),
      payment: {
        method: asPaymentMethod(paymentRaw.method),
        reference: asNonEmptyString(paymentRaw.reference, 200),
      },
      delivery: {
        status: asDeliveryStatus(deliveryRaw.status),
        address: asNonEmptyString(deliveryRaw.address, 600),
        feeCents: feeCents as number,
        note: asNonEmptyString(deliveryRaw.note, 1_000),
      },
      note,
      raw,
    };
  }

  if (raw.kind === "reservation") {
    const expiresAt = asNonEmptyString(raw.expiresAt, 100);
    if (!expiresAt || Number.isNaN(new Date(expiresAt).getTime())) {
      throw new Error("Date d’échéance de la réservation invalide.");
    }
    const depositRaw = isObject(raw.deposit) ? raw.deposit : {};
    const amountCents = depositRaw.amountCents ?? 0;
    if (!Number.isSafeInteger(amountCents) || (amountCents as number) < 0) {
      throw new Error("Montant d’acompte invalide.");
    }
    return {
      externalOrderId,
      kind: "reservation",
      createdAt,
      expiresAt,
      customer,
      line: parseLine(raw.line),
      deposit: {
        amountCents: amountCents as number,
        method: amountCents === 0 && !depositRaw.method ? "non_renseigne" : asPaymentMethod(depositRaw.method),
        reference: asNonEmptyString(depositRaw.reference, 200),
      },
      note,
      raw,
    };
  }

  throw new Error("Type de commande web inconnu.");
}

async function recordConflict(
  externalOrderId: string,
  kind: WebOrderKind,
  payload: unknown,
  errorMessage: string,
  now: Date,
): Promise<ImportWebOrderResult> {
  const stamp = now.toISOString();
  const previous = await db.webOrders.get(externalOrderId);
  await db.webOrders.put({
    externalOrderId,
    kind,
    status: "conflict",
    errorMessage,
    payload,
    createdAt: previous?.createdAt ?? stamp,
    updatedAt: stamp,
  });
  bumpInventory();
  return { outcome: "conflict", externalOrderId, kind, errorMessage };
}

function formatError(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Erreur lors de l’import de la commande web.";
}

/**
 * Imports one web sale or reservation into Stockat atomically.
 * Never throws on business conflicts: writes a `webOrders` row with `status: "conflict"` instead.
 */
export async function importWebOrder(raw: unknown, now = new Date()): Promise<ImportWebOrderResult> {
  const fallbackId = isObject(raw) ? asNonEmptyString(raw.externalOrderId, 300) || `invalid-${now.getTime()}` : `invalid-${now.getTime()}`;
  const fallbackKind: WebOrderKind = isObject(raw) && raw.kind === "reservation" ? "reservation" : "sale";

  let order: ParsedWebOrder;
  try {
    order = parseWebOrder(raw);
  } catch (error) {
    return recordConflict(fallbackId, fallbackKind, raw, formatError(error), now);
  }

  const existingRecord = await db.webOrders.get(order.externalOrderId);
  if (existingRecord?.status === "dismissed") {
    return { outcome: "dismissed", externalOrderId: order.externalOrderId, kind: order.kind };
  }

  if (order.kind === "sale") {
    const existingSale = await db.sales.where("externalOrderId").equals(order.externalOrderId).first();
    if (existingSale) {
      return {
        outcome: "already_imported",
        externalOrderId: order.externalOrderId,
        kind: "sale",
        localId: existingSale.id,
        receiptNumber: existingSale.receiptNumber,
      };
    }

    try {
      const settings = await db.settings.get("main");
      const products = await db.products.bulkGet(order.lines.map((line) => line.productId));
      const notes = [order.note];
      if (settings?.closeDays === true) {
        const closures = await db.closures.toArray();
        if (isDayClosed(localDay(order.createdAt), closures, now)) {
          notes.push(`Date commande web d’origine : ${localDay(order.createdAt)}`);
        }
      }
      for (const line of order.lines) {
        const product = products.find((item) => item?.id === line.productId);
        if (!product) continue;
        const expectedTtcCents = Math.round(splitMoney(product.salePrice, productPriceSettings(product, settings)).ttc * 100);
        if (expectedTtcCents !== line.unitPriceCents) {
          notes.push(
            `Prix web encaissé pour ${product.reference} : ${(line.unitPriceCents / 100).toFixed(2)} € (fiche : ${(expectedTtcCents / 100).toFixed(2)} €)`,
          );
        }
      }
      const saleId = await saveSale({
        externalOrderId: order.externalOrderId,
        pricesAreTtcOverride: 1,
        date: order.createdAt,
        customer: order.customer,
        lines: order.lines.map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
          unitPrice: line.unitPriceCents / 100,
        })),
        paymentMethod: order.payment.method,
        paymentReference: order.payment.reference,
        deliveryStatus: order.delivery.status,
        deliveryAddress: order.delivery.address || undefined,
        deliveryFee: order.delivery.feeCents / 100,
        deliveryNote: order.delivery.note || undefined,
        note: notes.filter(Boolean).join(" — "),
      });
      const sale = await db.sales.get(saleId);
      const stamp = now.toISOString();
      await db.webOrders.put({
        externalOrderId: order.externalOrderId,
        kind: "sale",
        status: "imported",
        localId: saleId,
        receiptNumber: sale?.receiptNumber,
        payload: order.raw,
        createdAt: existingRecord?.createdAt ?? stamp,
        updatedAt: stamp,
      });
      bumpInventory();
      return {
        outcome: "imported",
        externalOrderId: order.externalOrderId,
        kind: "sale",
        localId: saleId,
        receiptNumber: sale?.receiptNumber,
      };
    } catch (error) {
      return recordConflict(order.externalOrderId, "sale", order.raw, formatError(error), now);
    }
  }

  // Reservation (1 line per entry)
  const existingReservation = await db.reservations.where("externalOrderId").equals(order.externalOrderId).first();
  if (existingReservation) {
    return {
      outcome: "already_imported",
      externalOrderId: order.externalOrderId,
      kind: "reservation",
      localId: existingReservation.id,
    };
  }
  if (!order.customer.name.trim()) {
    return recordConflict(order.externalOrderId, "reservation", order.raw, "Le nom du client est obligatoire pour une réservation.", now);
  }
  if (new Date(order.expiresAt).getTime() <= now.getTime()) {
    return recordConflict(order.externalOrderId, "reservation", order.raw, "L’échéance de cette réservation est déjà dépassée.", now);
  }

  try {
    const party = await db.transaction("rw", db.parties, async () => findOrCreateWebClient(order.customer));
    const reservationId = await saveReservation({
      externalOrderId: order.externalOrderId,
      productId: order.line.productId,
      partyId: party.id,
      quantity: order.line.quantity,
      expiresAt: order.expiresAt,
      deposit: order.deposit.amountCents / 100,
      depositPaymentMethod: order.deposit.method,
      depositReference: order.deposit.reference,
      note: order.note,
    });
    const stamp = now.toISOString();
    await db.webOrders.put({
      externalOrderId: order.externalOrderId,
      kind: "reservation",
      status: "imported",
      localId: reservationId,
      payload: order.raw,
      createdAt: existingRecord?.createdAt ?? stamp,
      updatedAt: stamp,
    });
    bumpInventory();
    return {
      outcome: "imported",
      externalOrderId: order.externalOrderId,
      kind: "reservation",
      localId: reservationId,
    };
  } catch (error) {
    return recordConflict(order.externalOrderId, "reservation", order.raw, formatError(error), now);
  }
}

async function uploadWithConcurrency<T>(items: T[], limit: number, worker: (item: T) => Promise<void>) {
  const safeLimit = Math.max(1, Math.min(3, limit));
  let index = 0;
  const runners = Array.from({ length: Math.min(safeLimit, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index++];
      await worker(current);
    }
  });
  await Promise.all(runners);
}

let syncInFlight = false;

/**
 * Runs one full synchronization cycle:
 * 1) fetchOrders -> importWebOrder -> ackOrder (only imported/already_imported)
 * 2) status (knownPhotoIds)
 * 3) uploadPhoto (only missing photoIds referenced by published items)
 * 4) pushCatalog (fresh snapshot including any orders imported in step 1)
 */
export async function runWebSyncCycle(
  transport: WebSyncTransport,
  options: {
    loadPhoto?: (id: string) => Promise<string | null>;
    now?: Date;
    concurrency?: number;
  } = {},
): Promise<WebSyncCycleResult> {
  const now = options.now ?? new Date();
  if (syncInFlight) {
    return {
      skipped: true,
      imported: 0,
      alreadyImported: 0,
      conflicts: 0,
      photosUploaded: 0,
      catalogCount: 0,
      syncedAt: now.toISOString(),
    };
  }

  syncInFlight = true;
  try {
    let imported = 0;
    let alreadyImported = 0;
    let conflicts = 0;

    // 1. Pull pending orders first so the catalog push reflects them immediately.
    const { orders } = await transport.fetchOrders();
    for (const raw of Array.isArray(orders) ? orders : []) {
      const result = await importWebOrder(raw, now);
      if (result.outcome === "imported") {
        imported += 1;
        await transport.ackOrder(
          result.externalOrderId,
          result.kind === "sale"
            ? { outcome: "imported", localSaleId: result.localId, receiptNumber: result.receiptNumber }
            : { outcome: "imported", localReservationId: result.localId },
        );
      } else if (result.outcome === "already_imported") {
        alreadyImported += 1;
        await transport.ackOrder(
          result.externalOrderId,
          result.kind === "sale"
            ? { outcome: "imported", localSaleId: result.localId, receiptNumber: result.receiptNumber }
            : { outcome: "imported", localReservationId: result.localId },
        );
      } else if (result.outcome === "conflict") {
        conflicts += 1;
      }
    }

    // 2. Build fresh snapshot after order imports.
    const [products, movements, reservations, settings] = await Promise.all([
      db.products.toArray(),
      db.movements.toArray(),
      db.reservations.toArray(),
      db.settings.get("main"),
    ]);
    const snapshot = buildCatalogSnapshot({
      products,
      movements,
      reservations,
      settings,
      syncedAt: now.toISOString(),
    });

    // 3. Upload only missing photos referenced by published items.
    const status = await transport.status();
    const known = new Set(Array.isArray(status.knownPhotoIds) ? status.knownPhotoIds : []);
    const needed: { photoId: string; productId: string }[] = [];
    const seenPhoto = new Set<string>();
    for (const item of snapshot.items) {
      for (const photoId of item.photoIds) {
        if (known.has(photoId) || seenPhoto.has(photoId)) continue;
        seenPhoto.add(photoId);
        needed.push({ photoId, productId: item.id });
      }
    }

    let photosUploaded = 0;
    const reader = options.loadPhoto ?? loadPhoto;
    await uploadWithConcurrency(needed, options.concurrency ?? 3, async (entry) => {
      const dataUrl = await reader(entry.photoId);
      if (!dataUrl) return;
      await transport.uploadPhoto({ photoId: entry.photoId, productId: entry.productId, dataUrl });
      photosUploaded += 1;
    });

    // 4. Push complete published catalog snapshot.
    await transport.pushCatalog(snapshot);

    return {
      imported,
      alreadyImported,
      conflicts,
      photosUploaded,
      catalogCount: snapshot.items.length,
      syncedAt: snapshot.syncedAt,
    };
  } finally {
    syncInFlight = false;
  }
}

/** Retries importing a previously conflicted web order and acks it on success. */
export async function retryWebOrder(
  externalOrderId: string,
  transport: WebSyncTransport,
  now = new Date(),
): Promise<ImportWebOrderResult> {
  const row = await db.webOrders.get(externalOrderId);
  if (!row) throw new Error("Commande web introuvable.");
  const result = await importWebOrder(row.payload, now);
  if (result.outcome === "imported" || result.outcome === "already_imported") {
    await transport.ackOrder(
      result.externalOrderId,
      result.kind === "sale"
        ? { outcome: "imported", localSaleId: result.localId, receiptNumber: result.receiptNumber }
        : { outcome: "imported", localReservationId: result.localId },
    );
  }
  return result;
}

/** Marks a conflicted web order as handled/refunded outside Stockat and acks it as dismissed. */
export async function dismissWebOrder(
  externalOrderId: string,
  reason: string,
  transport: WebSyncTransport,
  now = new Date(),
): Promise<void> {
  const row = await db.webOrders.get(externalOrderId);
  if (!row) throw new Error("Commande web introuvable.");
  const cleanReason = reason.trim() || "Traitée hors Stockat";
  await transport.ackOrder(externalOrderId, { outcome: "dismissed", reason: cleanReason });
  await db.webOrders.update(externalOrderId, {
    status: "dismissed",
    errorMessage: cleanReason,
    updatedAt: now.toISOString(),
  });
  bumpInventory();
}

/** Lists unresolved conflict web orders, newest first. */
export async function listWebOrderConflicts(): Promise<WebOrder[]> {
  const rows = await db.webOrders.where("status").equals("conflict").toArray();
  return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export type BulkPublishResult = {
  updated: number;
  skippedZeroPrice: number;
  skippedArchived: number;
};

/**
 * Sets `webPublished` on a batch of products in one transaction.
 * When publishing (`true`), skips archived items and items with `salePrice <= 0`.
 */
export async function setProductsWebPublished(ids: string[], published: boolean): Promise<BulkPublishResult> {
  if (isLanClient()) {
    const res = await lanRpc<BulkPublishResult>("setProductsWebPublished", { ids, published });
    bumpLanRefresh();
    return res;
  }
  const uniqueIds = [...new Set(ids)];
  let updated = 0;
  let skippedZeroPrice = 0;
  let skippedArchived = 0;
  if (!uniqueIds.length) return { updated, skippedZeroPrice, skippedArchived };
  const stamp = nowIso();
  await db.transaction("rw", db.products, async () => {
    const items = await db.products.bulkGet(uniqueIds);
    for (const product of items) {
      if (!product) continue;
      if (published) {
        if (product.archived === 1) {
          skippedArchived += 1;
          continue;
        }
        if (!Number.isFinite(product.salePrice) || product.salePrice <= 0) {
          skippedZeroPrice += 1;
          continue;
        }
        if (product.webPublished === true) continue;
        await db.products.update(product.id, { webPublished: true, updatedAt: stamp });
        updated += 1;
      } else {
        if (!product.webPublished) continue;
        await db.products.update(product.id, { webPublished: undefined, updatedAt: stamp });
        updated += 1;
      }
    }
  });
  if (updated > 0) bumpInventory();
  return { updated, skippedZeroPrice, skippedArchived };
}

/** Publishes all non-archived products currently in stock with a sale price > 0 €. */
export async function publishAllSellableProducts(): Promise<BulkPublishResult> {
  if (isLanClient()) {
    const res = await lanRpc<BulkPublishResult>("publishAllSellableProducts");
    bumpLanRefresh();
    return res;
  }
  const [products, movements, reservations] = await Promise.all([
    db.products.toArray(),
    db.movements.toArray(),
    db.reservations.toArray(),
  ]);
  const rows = buildRows(products, movements, false, reservations);
  const eligibleIds = rows
    .filter((row) => row.status !== "restauration" && (row.sellable ?? row.available) > 0)
    .map((row) => row.id);
  return setProductsWebPublished(eligibleIds, true);
}
