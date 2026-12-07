import { validStoredPayments } from "@/lib/payments";
import { forgetClosingCheck } from "@/lib/closuresStore";
import { RECEIPTS_CHAIN_START } from "@/lib/closures";
import { bumpInventory, db } from "@/lib/db";
import { formatReceiptNumber } from "@/lib/receipts";
import { numberUnnumberedPurchases } from "@/lib/purchaseRegister";
import { withSettings } from "@/lib/settings";
import { saleDueCents } from "@/lib/settlement";
import { newId } from "@/lib/format";
import { asStatus } from "@/lib/status";
import type {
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
  DayClosure,
} from "@/lib/types";

/** VAT schemes a product or a sale line may carry (per-article VAT, 1.5.0). */
const VAT_SCHEMES = new Set<unknown>(["marge", "normale"]);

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
   * v5 : photos des articles. Presentes dans un export manuel (fichier autonome).
   * Absentes des sauvegardes automatiques : les photos sont alors copiees une
   * fois pour toutes, en fichiers, dans le sous-dossier "photos" de la sauvegarde.
   */
  photos?: Photo[];
  /** v6: day closures of the receipts book (optional setting). Absent before 1.5.0. */
  closures?: DayClosure[];
};

const PHOTO_DATA_URL = /^data:image\/(jpeg|png|webp);base64,/i;

function normalizeProduct(product: Product): Product {
  const reference = product.reference.trim().replace(/\s+/g, " ").toUpperCase();
  return {
    ...product,
    reference,
    referenceNormalized: reference.toLocaleLowerCase("fr"),
    status: asStatus(product.status),
    photo: product.photo ?? null,
    photoIds: Array.isArray(product.photoIds) ? product.photoIds.filter((id) => typeof id === "string") : undefined,
    archived: product.archived === 1 ? 1 : 0,
    widthCm: product.widthCm ?? null,
    heightCm: product.heightCm ?? null,
    depthCm: product.depthCm ?? null,
    lengthCm: product.lengthCm ?? null,
    diameterCm: product.diameterCm ?? null,
    material: product.material ?? "",
    era: product.era ?? "",
    style: product.style ?? "",
    condition: product.condition ?? "non_renseigne",
    storageLocation: product.storageLocation ?? "",
    provenance: product.provenance ?? "",
    supplierInvoiceNumber: product.supplierInvoiceNumber ?? "",
  };
}

function normalizeMovement(
  move: Movement,
  product: Product | undefined,
  party: Party | undefined,
  settings: Settings | undefined,
  version: BackupFile["version"],
): Movement {
  const estimated = version < 3;
  return {
    ...move,
    unitPriceCents: Number.isSafeInteger(move.unitPriceCents)
      ? move.unitPriceCents
      : Math.round(move.unitPrice * 100),
    unitCost: Number.isFinite(move.unitCost) ? move.unitCost : product?.purchasePrice ?? 0,
    unitCostCents: Number.isSafeInteger(move.unitCostCents)
      ? move.unitCostCents
      : Math.round((Number.isFinite(move.unitCost) ? move.unitCost ?? 0 : product?.purchasePrice ?? 0) * 100),
    vatRate: Number.isFinite(move.vatRate) ? move.vatRate : settings?.vatRate ?? 20,
    // Keep a frozen TTC flag (1) even if the shop later switched to HT (0).
    pricesAreTtc:
      move.pricesAreTtc === 0 ? 0 : move.pricesAreTtc === 1 ? 1 : settings?.pricesAreTtc === 0 ? 0 : 1,
    productReference: move.productReference ?? product?.reference ?? "",
    productName: move.productName ?? product?.name ?? "Article archivé",
    businessName: move.businessName ?? settings?.businessName ?? "",
    businessOwnerName: move.businessOwnerName ?? settings?.ownerName ?? "",
    businessAddress: move.businessAddress ?? settings?.address ?? "",
    businessPhone: move.businessPhone ?? settings?.phone ?? "",
    businessSiret: move.businessSiret ?? settings?.siret ?? "",
    party: move.party ?? "",
    partyAddress: move.partyAddress ?? party?.address ?? "",
    partyPhone: move.partyPhone ?? party?.phone ?? "",
    partyEmail: move.partyEmail ?? party?.email ?? "",
    note: move.note ?? "",
    updatedAt: move.updatedAt ?? move.createdAt,
    migrationQuality: move.migrationQuality ?? (estimated ? "estimated" : "exact"),
  };
}

/** Settings without what belongs to this computer only (the articles layout). */
function withoutLocalPreferences(settings: Settings): Settings {
  const copy = { ...settings };
  delete copy.articlesView;
  return copy;
}

export async function exportBackup(options: { photos?: boolean } = {}): Promise<BackupFile> {
  const withPhotos = options.photos !== false;
  return db.transaction("r", [
    db.settings, db.products, db.movements, db.parties, db.sales, db.reservations,
    db.restorationCosts, db.inventorySessions, db.inventoryCounts, db.photos, db.closures,
  ], async () => {
    const settings = await db.settings.get("main");
    const file: BackupFile = {
      version: 6 as const,
      exportedAt: new Date().toISOString(),
      // The articles layout is this computer's preference: not carried to another one.
      settings: settings ? withoutLocalPreferences(settings) : undefined,
      products: await db.products.toArray(),
      movements: await db.movements.toArray(),
      parties: await db.parties.toArray(),
      sales: await db.sales.toArray(),
      reservations: await db.reservations.toArray(),
      restorationCosts: await db.restorationCosts.toArray(),
      inventorySessions: await db.inventorySessions.toArray(),
      inventoryCounts: await db.inventoryCounts.toArray(),
      closures: await db.closures.toArray(),
    };
    if (withPhotos) file.photos = await db.photos.toArray();
    return file;
  });
}

/** Identifiants de toutes les photos (pour la copie incrementale des sauvegardes). */
export async function listPhotoIds(): Promise<string[]> {
  return (await db.photos.toCollection().primaryKeys()) as string[];
}

/** Copies any photo not yet present in the desktop backup folder to disk. */
export async function syncDesktopPhotos(): Promise<void> {
  if (typeof window === "undefined") return;
  const desktop = window.stockat;
  if (!desktop?.backupPhotoIndex || !desktop.backupPhoto) return;
  const saved = new Set(await desktop.backupPhotoIndex());
  for (const id of await listPhotoIds()) {
    if (saved.has(id)) continue;
    const photo = await db.photos.get(id);
    if (photo) await desktop.backupPhoto(id, photo.dataUrl);
  }
}

/** Validates a parsed backup before touching local data or safety snapshots. */
export function validateBackup(input: unknown): BackupFile {
  assertBackup(input);
  return input;
}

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

function assertBackup(data: unknown): asserts data is BackupFile {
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
    (data.photos != null && (!Array.isArray(data.photos) || data.photos.length > 200_000))
  ) {
    throw new Error("Fichier de sauvegarde invalide");
  }
  if (
    data.settings != null &&
    (!isObject(data.settings) ||
      !validText(data.settings.businessName, 500) ||
      !validNumber(data.settings.vatRate, { min: 0 }) ||
      // Rayons (1.5.0): a list of names and a category -> rayon map.
      (data.settings.rayons !== undefined &&
        (!Array.isArray(data.settings.rayons) || data.settings.rayons.some((name: unknown) => typeof name !== "string"))) ||
      (data.settings.categoryRayons !== undefined &&
        (!isObject(data.settings.categoryRayons) || Array.isArray(data.settings.categoryRayons) ||
          Object.values(data.settings.categoryRayons).some((name) => typeof name !== "string"))))
  ) {
    throw new Error("Les réglages de la sauvegarde sont invalides.");
  }
  const productIds = new Set<string>();
  const references = new Set<string>();
  for (const value of data.products) {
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
        (!validText(value.photo, 5_000_000) ||
          !/^data:image\/(jpeg|png|webp);base64,/i.test(value.photo))) ||
      (value.photoIds != null &&
        (!Array.isArray(value.photoIds) ||
          value.photoIds.length > 50 ||
          !value.photoIds.every((id) => validText(id, 200)))) ||
      // Per-article VAT (1.5.0): optional own rate and scheme.
      (value.vatRate !== undefined && !validNumber(value.vatRate, { min: 0 })) ||
      (value.vatScheme !== undefined && !VAT_SCHEMES.has(value.vatScheme))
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
  for (const value of Array.isArray(data.photos) ? data.photos : []) {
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
  const partyIds = new Set<string>();
  for (const value of Array.isArray(data.parties) ? data.parties : []) {
    if (!isObject(value) || !validText(value.id, 200) || !validText(value.name, 500) || !validText(value.kind, 20)) {
      throw new Error("Une fiche client ou fournisseur est invalide.");
    }
    if (partyIds.has(value.id)) throw new Error("La sauvegarde contient des tiers en double.");
    partyIds.add(value.id);
  }
  const movementIds = new Set<string>();
  const reasons = {
    // depot / restitution: consignment (dépôt-vente), since 1.5.0.
    entree: new Set(["achat", "livraison", "retour", "inventaire", "autre", "depot"]),
    sortie: new Set(["vente", "perte", "inventaire", "autre", "restitution"]),
  };
  for (const value of data.movements) {
    if (
      !isObject(value) ||
      !validText(value.id, 200) ||
      !validText(value.productId, 200) ||
      !productIds.has(value.productId) ||
      (value.type !== "entree" && value.type !== "sortie") ||
      !validText(value.reason, 30) ||
      !reasons[value.type as "entree" | "sortie"].has(value.reason) ||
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
      data.version >= 3 &&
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
  const sales = Array.isArray(data.sales) ? data.sales : [];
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
  if (data.version >= 4) {
    for (const value of data.movements) {
      if (isObject(value) && value.saleId != null && (!validText(value.saleId, 200) || !saleIds.has(value.saleId))) {
        throw new Error("Un mouvement référence une vente absente.");
      }
    }
  }
  // A sale split between methods: the parts must add up to what was collected,
  // or the receipt would print amounts that do not match the sale.
  for (const value of sales) {
    if (!Array.isArray(value.payments)) continue;
    const lines = data.movements.filter((move) => isObject(move) && move.saleId === value.id) as Movement[];
    const partsCents = value.payments.reduce((sum: number, part: { amountCents: number }) => sum + part.amountCents, 0);
    if (!lines.length || partsCents !== saleDueCents(value, lines)) {
      throw new Error("Une vente de la sauvegarde est invalide.");
    }
  }
  const reservationIds = new Set<string>();
  for (const value of Array.isArray(data.reservations) ? data.reservations : []) {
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
  for (const value of Array.isArray(data.restorationCosts) ? data.restorationCosts : []) {
    if (
      !isObject(value) || !validText(value.id, 200) ||
      !validText(value.productId, 200) || !productIds.has(value.productId) ||
      !validNumber(value.amountCents, { integer: true, min: 0 })
    ) {
      throw new Error("Un coût de restauration de la sauvegarde est invalide.");
    }
  }
  const sessionIds = new Set<string>();
  for (const value of Array.isArray(data.inventorySessions) ? data.inventorySessions : []) {
    if (
      !isObject(value) || !validText(value.id, 200) ||
      !["draft", "completed", "cancelled"].includes(String(value.status))
    ) {
      throw new Error("Une session d’inventaire de la sauvegarde est invalide.");
    }
    if (sessionIds.has(value.id)) throw new Error("La sauvegarde contient des inventaires en double.");
    sessionIds.add(value.id);
  }
  for (const value of Array.isArray(data.inventoryCounts) ? data.inventoryCounts : []) {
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
  const closureDays = new Set<string>();
  const hash = (text: unknown) => typeof text === "string" && /^[0-9a-f]{64}$/.test(text);
  for (const value of Array.isArray(data.closures) ? data.closures : []) {
    if (
      !isObject(value) || typeof value.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.day) ||
      value.id !== value.day || closureDays.has(value.day) ||
      !validNumber(value.count, { integer: true, min: 0 }) ||
      !validNumber(value.totalCents, { integer: true }) ||
      !validNumber(value.cumulativeCents, { integer: true }) ||
      !isObject(value.byPayment) || !Object.values(value.byPayment).every((cents) => validNumber(cents, { integer: true })) ||
      !validText(value.firstLine, 300) || !validText(value.lastLine, 300) || !validText(value.createdAt, 100) ||
      !hash(value.hash) ||
      // The first closure of the chain starts from a fixed text, not a fingerprint.
      !(hash(value.previousHash) || value.previousHash === RECEIPTS_CHAIN_START)
    ) {
      throw new Error("Une clôture de la sauvegarde est invalide.");
    }
    closureDays.add(value.day);
  }
}

export async function importBackup(value: unknown) {
  // The data is replaced: the next closing check must read the whole book.
  forgetClosingCheck();
  assertBackup(value);
  const data = value;
  const parties = (Array.isArray(data.parties) ? data.parties : []).map((party) => ({
    ...party,
    nameNormalized: party.name.trim().replace(/\s+/g, " ").toLocaleLowerCase("fr"),
  }));
  const products = data.products.map(normalizeProduct);
  const photos = await collectPhotos(products, Array.isArray(data.photos) ? data.photos : []);
  const productsById = new Map(products.map((product) => [product.id, product]));
  const partiesById = new Map(parties.map((party) => [party.id, party]));
  const settings = data.settings ? withSettings({}, data.settings) : undefined;
  // Read before the tables are cleared (see the 1.5 options below).
  const current = await db.settings.get("main");
  const movements = data.movements.map((move) =>
    normalizeMovement(
      move,
      productsById.get(move.productId),
      move.partyId ? partiesById.get(move.partyId) : undefined,
      settings,
      data.version,
    ),
  );
  const rawSales = Array.isArray(data.sales)
    ? data.sales
    : movements
        .filter((move) => move.type === "sortie" && move.reason === "vente")
        .map((move): Sale => ({
          id: move.saleId ?? `legacy-sale:${move.id}`,
          receiptNumber: move.receiptNumber ?? move.id.slice(0, 12).toUpperCase(),
          date: move.date,
          partyId: move.partyId,
          customerName: move.party ?? "",
          customerAddress: move.partyAddress ?? "",
          customerPhone: move.partyPhone ?? "",
          customerEmail: move.partyEmail ?? "",
          paymentMethod: "non_renseigne",
          paymentReference: "",
          deliveryStatus: "non_requise",
          deliveryAddress: "",
          deliveryFeeCents: 0,
          deliveryNote: "",
          depositCents: 0,
          businessName: move.businessName ?? "",
          businessOwnerName: move.businessOwnerName ?? "",
          businessAddress: move.businessAddress ?? "",
          businessPhone: move.businessPhone ?? "",
          businessSiret: move.businessSiret ?? "",
          note: "",
          status: move.voidedAt ? "voided" : "active",
          createdAt: move.createdAt,
          updatedAt: move.updatedAt ?? move.createdAt,
          voidedAt: move.voidedAt,
        }));
  const sales = rawSales.map((sale) => {
    const deliveryFeeCents = sale.deliveryFeeCents ?? 0;
    const depositCents = sale.depositCents ?? 0;
    return {
      ...sale,
      deliveryFeeCents: Number.isSafeInteger(deliveryFeeCents) && deliveryFeeCents >= 0 ? deliveryFeeCents : 0,
      depositCents: Number.isSafeInteger(depositCents) && depositCents >= 0 ? depositCents : 0,
    };
  });
  const saleByMovement = new Map(
    movements.filter((move) => move.type === "sortie" && move.reason === "vente")
      .map((move) => [move.id, move.saleId ?? `legacy-sale:${move.id}`]),
  );
  for (const move of movements) {
    if (!move.saleId && saleByMovement.has(move.id)) move.saleId = saleByMovement.get(move.id);
  }
  const reservations = Array.isArray(data.reservations) ? data.reservations : [];
  const restorationCosts = Array.isArray(data.restorationCosts) ? data.restorationCosts : [];
  const inventorySessions = Array.isArray(data.inventorySessions) ? data.inventorySessions : [];
  const inventoryCounts = Array.isArray(data.inventoryCounts) ? data.inventoryCounts : [];
  // A backup made before 1.5.0 has no closures: they are rebuilt at next startup if the setting is on.
  const closures = Array.isArray(data.closures) ? data.closures : [];
  const sequenceByYear = new Map<number, number>();
  for (const movement of [...movements].sort((a, b) => a.date.localeCompare(b.date))) {
    if (movement.type !== "sortie" || movement.reason !== "vente") continue;
    const year = new Date(movement.date).getFullYear();
    const next = (sequenceByYear.get(year) ?? 0) + 1;
    sequenceByYear.set(year, next);
    movement.receiptNumber ??= formatReceiptNumber(year, next);
  }
  // Backups made before 1.4.0 have no register numbers: give them in the same
  // chronological order the register used to show.
  numberUnnumberedPurchases(movements);
  await db.transaction("rw", [
    db.products, db.movements, db.settings, db.parties, db.sales, db.reservations,
    db.restorationCosts, db.inventorySessions, db.inventoryCounts, db.photos, db.closures,
  ], async () => {
    await db.photos.clear();
    if (photos.length) await db.photos.bulkAdd(photos);
    await db.products.clear();
    await db.movements.clear();
    await db.settings.clear();
    await db.parties.clear();
    await db.sales.clear();
    await db.reservations.clear();
    await db.restorationCosts.clear();
    await db.inventorySessions.clear();
    await db.inventoryCounts.clear();
    await db.closures.clear();
    if (products.length) await db.products.bulkAdd(products);
    if (movements.length) await db.movements.bulkAdd(movements);
    if (parties.length) await db.parties.bulkAdd(parties);
    if (settings) {
      // Backups made before 1.5 (format < 6) know nothing of the 1.5 options:
      // keep the shop's current choice instead of turning them off.
      if (data.version < 6) {
        if (current?.closeDays) settings.closeDays = true;
        if (current?.consignment) settings.consignment = true;
      }
      // The VAT question stays answered, and the articles layout stays this computer's.
      if (current?.vatAsked) settings.vatAsked = 1;
      if (current?.articlesView) settings.articlesView = current.articlesView;
      else delete settings.articlesView;
      await db.settings.put(settings);
    }
    if (sales.length) await db.sales.bulkAdd(sales);
    if (reservations.length) await db.reservations.bulkAdd(reservations);
    if (restorationCosts.length) await db.restorationCosts.bulkAdd(restorationCosts);
    if (inventorySessions.length) await db.inventorySessions.bulkAdd(inventorySessions);
    if (inventoryCounts.length) await db.inventoryCounts.bulkAdd(inventoryCounts);
    if (closures.length) await db.closures.bulkAdd(closures);
  });
  bumpInventory();
}

/**
 * Rassemble les photos a restaurer :
 * - photos integrees au fichier (export manuel v5),
 * - sinon, fichiers du dossier de sauvegarde (sauvegarde automatique v5),
 * - ancienne photo integree a la fiche (sauvegardes v1 a v4), convertie.
 * Une photo introuvable est simplement retiree de la fiche.
 */
async function collectPhotos(products: Product[], embedded: Photo[]): Promise<Photo[]> {
  const byId = new Map(embedded.map((photo) => [photo.id, photo]));
  const out: Photo[] = [];
  const stamp = new Date().toISOString();
  for (const product of products) {
    const kept: string[] = [];
    for (const id of product.photoIds ?? []) {
      let photo = byId.get(id);
      if (!photo && typeof window !== "undefined" && window.stockat?.readBackupPhoto) {
        const dataUrl = await window.stockat.readBackupPhoto(id).catch(() => null);
        if (dataUrl) photo = { id, productId: product.id, dataUrl, createdAt: stamp };
      }
      if (photo) {
        out.push({ ...photo, productId: product.id, createdAt: photo.createdAt || stamp });
        kept.push(id);
      }
    }
    if (!kept.length && product.photo) {
      const id = newId();
      out.push({ id, productId: product.id, dataUrl: product.photo, createdAt: stamp });
      kept.push(id);
    }
    product.photoIds = kept;
    product.photo = null;
  }
  return out;
}

export async function resetAll() {
  // The data is replaced: the next closing check must read the whole book.
  forgetClosingCheck();
  await db.transaction("rw", [
    db.products, db.movements, db.settings, db.parties, db.sales, db.reservations,
    db.restorationCosts, db.inventorySessions, db.inventoryCounts, db.photos, db.closures,
  ], async () => {
    await db.photos.clear();
    await db.products.clear();
    await db.movements.clear();
    await db.settings.clear();
    await db.parties.clear();
    await db.sales.clear();
    await db.reservations.clear();
    await db.restorationCosts.clear();
    await db.inventorySessions.clear();
    await db.inventoryCounts.clear();
    await db.closures.clear();
  });
  bumpInventory();
}
