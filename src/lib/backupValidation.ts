import { validStoredPayments } from "@/lib/payments";
import { RECEIPTS_CHAIN_START } from "@/lib/closures";
import { saleDueCents } from "@/lib/settlement";
import type {
  DayClosure,
  InventoryCount,
  InventorySession,
  Movement,
  Party,
  Photo,
  Product,
  Reservation,
  RestorationCost,
  Sale,
  Settings,
  WebOrder,
} from "@/lib/types";

/** VAT schemes a product or a sale line may carry (per-article VAT, 1.5.0). */
const VAT_SCHEMES = new Set<unknown>(["marge", "normale"]);
const PHOTO_DATA_URL = /^data:image\/(jpeg|png|webp);base64,/i;
const MOVEMENT_REASONS = {
  // depot / restitution: consignment (dépôt-vente), since 1.5.0.
  entree: new Set(["achat", "livraison", "retour", "inventaire", "autre", "depot"]),
  sortie: new Set(["vente", "perte", "inventaire", "autre", "restitution"]),
};

export type BackupFile = {
  version: 1 | 2 | 3 | 4 | 5 | 6;
  exportedAt: string;
  settings: Settings | undefined;
  products: Product[];
  movements: Movement[];
  parties?: Party[];
  sales?: Sale[];
  reservations?: Reservation[];
  restorationCosts?: RestorationCost[];
  inventorySessions?: InventorySession[];
  inventoryCounts?: InventoryCount[];
  /**
   * v5: article photos. Included in manual exports (self-contained file),
   * omitted from automatic backups where photos are stored once as files.
   */
  photos?: Photo[];
  /** v6: day closures of the receipts book (optional setting). Absent before 1.5.0. */
  closures?: DayClosure[];
  /** Optional web sync order import history and conflicts (Dexie v8). */
  webOrders?: WebOrder[];
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validText(value: unknown, max = 10_000): value is string {
  return typeof value === "string" && value.length <= max;
}

function validNumber(value: unknown, options: { integer?: boolean; min?: number } = {}): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    (!options.integer || Number.isSafeInteger(value)) &&
    (options.min == null || value >= options.min)
  );
}

function validateSettings(settings: unknown) {
  if (settings == null) return;
  if (
    !isObject(settings) ||
    !validText(settings.businessName, 500) ||
    !validNumber(settings.vatRate, { min: 0 }) ||
    // Rayons (1.5.0): a list of names and a category -> rayon map.
    (settings.rayons !== undefined &&
      (!Array.isArray(settings.rayons) || settings.rayons.some((name: unknown) => typeof name !== "string"))) ||
    (settings.categoryRayons !== undefined &&
      (!isObject(settings.categoryRayons) || Array.isArray(settings.categoryRayons) ||
        Object.values(settings.categoryRayons).some((name) => typeof name !== "string")))
  ) {
    throw new Error("Les réglages de la sauvegarde sont invalides.");
  }
}

function validateProducts(rawProducts: unknown[]): Set<string> {
  const productIds = new Set<string>();
  const references = new Set<string>();
  for (const value of rawProducts) {
    if (
      !isObject(value) ||
      !validText(value.id, 200) ||
      !validText(value.reference, 200) ||
      !value.reference.trim() ||
      !validText(value.name, 500) ||
      !value.name.trim() ||
      !validNumber(value.purchasePrice, { min: 0 }) ||
      !validNumber(value.salePrice, { min: 0 }) ||
      !validNumber(value.initialStock, { integer: true, min: 0 }) ||
      !validNumber(value.alertThreshold, { integer: true, min: 0 }) ||
      (value.photo != null &&
        (!validText(value.photo, 5_000_000) || !PHOTO_DATA_URL.test(value.photo))) ||
      (value.photoIds != null &&
        (!Array.isArray(value.photoIds) ||
          value.photoIds.length > 50 ||
          !value.photoIds.every((id) => validText(id, 200)))) ||
      // Per-article VAT (1.5.0): optional own rate and scheme.
      (value.vatRate !== undefined && !validNumber(value.vatRate, { min: 0 })) ||
      (value.vatScheme !== undefined && !VAT_SCHEMES.has(value.vatScheme)) ||
      (value.webPublished !== undefined && typeof value.webPublished !== "boolean")
    ) {
      throw new Error("Une fiche article de la sauvegarde est invalide.");
    }
    const reference = value.reference.trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");
    if (productIds.has(value.id) || references.has(reference)) {
      throw new Error("La sauvegarde contient des articles en double.");
    }
    productIds.add(value.id);
    references.add(reference);
  }
  return productIds;
}

function validatePhotos(rawPhotos: unknown) {
  for (const value of Array.isArray(rawPhotos) ? rawPhotos : []) {
    if (
      !isObject(value) ||
      !validText(value.id, 200) ||
      !validText(value.productId, 200) ||
      !validText(value.dataUrl, 12_000_000) ||
      !PHOTO_DATA_URL.test(value.dataUrl)
    ) {
      throw new Error("Une photo de la sauvegarde est invalide.");
    }
  }
}

function validateParties(rawParties: unknown): Set<string> {
  const partyIds = new Set<string>();
  for (const value of Array.isArray(rawParties) ? rawParties : []) {
    if (!isObject(value) || !validText(value.id, 200) || !validText(value.name, 500) || !validText(value.kind, 20)) {
      throw new Error("Une fiche client ou fournisseur est invalide.");
    }
    if (partyIds.has(value.id)) throw new Error("La sauvegarde contient des tiers en double.");
    partyIds.add(value.id);
  }
  return partyIds;
}

function validateMovements(rawMovements: unknown[], version: number, productIds: Set<string>, partyIds: Set<string>) {
  const movementIds = new Set<string>();
  for (const value of rawMovements) {
    if (
      !isObject(value) ||
      !validText(value.id, 200) ||
      !validText(value.productId, 200) ||
      !productIds.has(value.productId) ||
      (value.type !== "entree" && value.type !== "sortie") ||
      !validText(value.reason, 30) ||
      !MOVEMENT_REASONS[value.type as "entree" | "sortie"].has(value.reason) ||
      !validNumber(value.quantity, { integer: true, min: 1 }) ||
      !validNumber(value.unitPrice, { min: 0 }) ||
      !validText(value.date, 100) ||
      Number.isNaN(new Date(value.date).getTime()) ||
      (value.vatScheme !== undefined && !VAT_SCHEMES.has(value.vatScheme)) ||
      (value.purchaseVatRecoverable !== undefined && typeof value.purchaseVatRecoverable !== "boolean")
    ) {
      throw new Error("Un mouvement de la sauvegarde est invalide.");
    }
    if (value.partyId != null && (!validText(value.partyId, 200) || !partyIds.has(value.partyId))) {
      throw new Error("Un mouvement référence un client ou fournisseur absent.");
    }
    if (
      version >= 3 &&
      (!validNumber(value.unitPriceCents, { integer: true, min: 0 }) ||
        !validNumber(value.unitCostCents, { integer: true, min: 0 }) ||
        // Purchases recorded from the article form had no VAT rate until 1.5.0,
        // and inventory exit adjustments before 1.5.4 also omitted it: fill from
        // settings in normalizeMovement. Sales always had one and stay refused.
        ((value.vatRate !== undefined || (value.type !== "entree" && value.reason !== "inventaire")) &&
          !validNumber(value.vatRate, { min: 0 })) ||
        // Commission of a consigned sale (negative only for a guaranteed net).
        (value.consignmentCommissionCents !== undefined && !validNumber(value.consignmentCommissionCents, { integer: true })))
    ) {
      throw new Error("Un mouvement récent ne contient pas ses données financières historiques.");
    }
    if (movementIds.has(value.id)) throw new Error("La sauvegarde contient des mouvements en double.");
    movementIds.add(value.id);
  }
}

function validateSales(rawSales: unknown, rawMovements: unknown[], version: number, partyIds: Set<string>) {
  const sales = Array.isArray(rawSales) ? rawSales : [];
  const saleIds = new Set<string>();
  for (const value of sales) {
    if (
      !isObject(value) || !validText(value.id, 200) || !validText(value.receiptNumber, 200) ||
      !validText(value.date, 100) || Number.isNaN(new Date(value.date).getTime()) ||
      (value.partyId != null && (!validText(value.partyId, 200) || !partyIds.has(value.partyId))) ||
      (value.status !== "active" && value.status !== "voided") ||
      (value.deliveryVatRate !== undefined && !validNumber(value.deliveryVatRate, { min: 0 })) ||
      // Several payment methods (1.5.0): optional, 2 to 10 valid parts.
      !validStoredPayments(value.payments)
    ) {
      throw new Error("Une vente de la sauvegarde est invalide.");
    }
    if (saleIds.has(value.id)) throw new Error("La sauvegarde contient des ventes en double.");
    saleIds.add(value.id);
  }
  if (version >= 4) {
    for (const value of rawMovements) {
      if (isObject(value) && value.saleId != null && (!validText(value.saleId, 200) || !saleIds.has(value.saleId))) {
        throw new Error("Un mouvement référence une vente absente.");
      }
    }
  }
  // A sale split between methods: the parts must add up to what was collected,
  // or the receipt would print amounts that do not match the sale.
  for (const value of sales) {
    if (!isObject(value) || !Array.isArray(value.payments)) continue;
    const lines = rawMovements.filter((move) => isObject(move) && move.saleId === value.id) as Movement[];
    const partsCents = value.payments.reduce((sum: number, part: { amountCents: number }) => sum + part.amountCents, 0);
    if (!lines.length || partsCents !== saleDueCents(value as unknown as Sale, lines)) {
      throw new Error("Une vente de la sauvegarde est invalide.");
    }
  }
}

function validateReservations(rawReservations: unknown, productIds: Set<string>, partyIds: Set<string>) {
  const reservationIds = new Set<string>();
  for (const value of Array.isArray(rawReservations) ? rawReservations : []) {
    if (
      !isObject(value) || !validText(value.id, 200) ||
      !validText(value.productId, 200) || !productIds.has(value.productId) ||
      // Active reservations must reference an existing client; closed ones
      // retain their historical partyId even if the client card was deleted.
      !validText(value.partyId, 200) || (value.status === "active" && !partyIds.has(value.partyId)) ||
      !validNumber(value.quantity, { integer: true, min: 1 }) ||
      !validNumber(value.depositCents, { integer: true, min: 0 }) ||
      !["active", "converted", "cancelled", "expired"].includes(String(value.status))
    ) {
      throw new Error("Une réservation de la sauvegarde est invalide.");
    }
    if (reservationIds.has(value.id)) throw new Error("La sauvegarde contient des réservations en double.");
    reservationIds.add(value.id);
  }
}

function validateRestorationCosts(rawCosts: unknown, productIds: Set<string>) {
  for (const value of Array.isArray(rawCosts) ? rawCosts : []) {
    if (
      !isObject(value) || !validText(value.id, 200) ||
      !validText(value.productId, 200) || !productIds.has(value.productId) ||
      !validNumber(value.amountCents, { integer: true, min: 0 })
    ) {
      throw new Error("Un coût de restauration de la sauvegarde est invalide.");
    }
  }
}

function validateInventory(rawSessions: unknown, rawCounts: unknown, productIds: Set<string>) {
  const sessionIds = new Set<string>();
  for (const value of Array.isArray(rawSessions) ? rawSessions : []) {
    if (
      !isObject(value) || !validText(value.id, 200) ||
      !["draft", "completed", "cancelled"].includes(String(value.status))
    ) {
      throw new Error("Une session d’inventaire de la sauvegarde est invalide.");
    }
    if (sessionIds.has(value.id)) throw new Error("La sauvegarde contient des inventaires en double.");
    sessionIds.add(value.id);
  }
  for (const value of Array.isArray(rawCounts) ? rawCounts : []) {
    if (
      !isObject(value) || !validText(value.id, 200) ||
      !validText(value.sessionId, 200) || !sessionIds.has(value.sessionId) ||
      !validText(value.productId, 200) || !productIds.has(value.productId) ||
      !validNumber(value.expectedQuantity, { integer: true, min: 0 }) ||
      (value.countedQuantity != null && !validNumber(value.countedQuantity, { integer: true, min: 0 }))
    ) {
      throw new Error("Un comptage d’inventaire de la sauvegarde est invalide.");
    }
  }
}

function validateClosures(rawClosures: unknown) {
  const closureDays = new Set<string>();
  const isSha256 = (text: unknown) => typeof text === "string" && /^[0-9a-f]{64}$/.test(text);
  for (const value of Array.isArray(rawClosures) ? rawClosures : []) {
    if (
      !isObject(value) || typeof value.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.day) ||
      value.id !== value.day || closureDays.has(value.day) ||
      !validNumber(value.count, { integer: true, min: 0 }) ||
      !validNumber(value.totalCents, { integer: true }) ||
      !validNumber(value.cumulativeCents, { integer: true }) ||
      !isObject(value.byPayment) || !Object.values(value.byPayment).every((cents) => validNumber(cents, { integer: true })) ||
      !validText(value.firstLine, 300) || !validText(value.lastLine, 300) || !validText(value.createdAt, 100) ||
      !isSha256(value.hash) ||
      // The first closure of the chain starts from a fixed text, not a fingerprint.
      !(isSha256(value.previousHash) || value.previousHash === RECEIPTS_CHAIN_START)
    ) {
      throw new Error("Une clôture de la sauvegarde est invalide.");
    }
    closureDays.add(value.day);
  }
}

function validateWebOrders(rawWebOrders: unknown) {
  const seen = new Set<string>();
  for (const value of Array.isArray(rawWebOrders) ? rawWebOrders : []) {
    if (
      !isObject(value) ||
      !validText(value.externalOrderId, 300) ||
      !value.externalOrderId.trim() ||
      seen.has(value.externalOrderId) ||
      !["sale", "reservation"].includes(String(value.kind)) ||
      !["imported", "conflict", "dismissed"].includes(String(value.status)) ||
      !validText(value.createdAt, 100) ||
      !validText(value.updatedAt, 100)
    ) {
      throw new Error("Une commande web de la sauvegarde est invalide.");
    }
    seen.add(value.externalOrderId);
  }
}

/** Validates an untrusted parsed backup payload across every entity and cross-reference. */
export function assertBackup(data: unknown): asserts data is BackupFile {
  if (
    !isObject(data) ||
    (data.version !== 1 && data.version !== 2 && data.version !== 3 && data.version !== 4 && data.version !== 5 && data.version !== 6) ||
    !validText(data.exportedAt, 100) ||
    !Array.isArray(data.products) ||
    !Array.isArray(data.movements) ||
    data.products.length > 100_000 ||
    data.movements.length > 1_000_000 ||
    (data.parties != null && !Array.isArray(data.parties)) ||
    (data.sales != null && !Array.isArray(data.sales)) ||
    (data.reservations != null && !Array.isArray(data.reservations)) ||
    (data.restorationCosts != null && !Array.isArray(data.restorationCosts)) ||
    (data.inventorySessions != null && !Array.isArray(data.inventorySessions)) ||
    (data.inventoryCounts != null && !Array.isArray(data.inventoryCounts)) ||
    (data.closures != null && !Array.isArray(data.closures)) ||
    (data.webOrders != null && !Array.isArray(data.webOrders)) ||
    (data.photos != null && (!Array.isArray(data.photos) || data.photos.length > 200_000))
  ) {
    throw new Error("Fichier de sauvegarde invalide");
  }
  validateSettings(data.settings);
  const productIds = validateProducts(data.products);
  validatePhotos(data.photos);
  const partyIds = validateParties(data.parties);
  validateMovements(data.movements, data.version, productIds, partyIds);
  validateSales(data.sales, data.movements, data.version, partyIds);
  validateReservations(data.reservations, productIds, partyIds);
  validateRestorationCosts(data.restorationCosts, productIds);
  validateInventory(data.inventorySessions, data.inventoryCounts, productIds);
  validateClosures(data.closures);
  validateWebOrders(data.webOrders);
}
