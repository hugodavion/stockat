import { bumpInventory, db } from "@/lib/db";
import { formatReceiptNumber } from "@/lib/receipts";
import { withSettings } from "@/lib/settings";
import { asStatus } from "@/lib/status";
import type { Movement, Party, Product, Settings } from "@/lib/types";

export type BackupFile = {
  version: 1 | 2 | 3;
  exportedAt: string;
  settings: Settings | undefined;
  products: Product[];
  movements: Movement[];
  parties?: Party[];
};

function normalizeProduct(product: Product): Product {
  const reference = product.reference.trim().replace(/\s+/g, " ").toUpperCase();
  return {
    ...product,
    reference,
    referenceNormalized: reference.toLocaleLowerCase("fr"),
    status: asStatus(product.status),
    photo: product.photo ?? null,
    archived: product.archived === 1 ? 1 : 0,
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
    pricesAreTtc: move.pricesAreTtc === 0 ? 0 : settings?.pricesAreTtc === 0 ? 0 : 1,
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

export async function exportBackup(): Promise<BackupFile> {
  return db.transaction("r", db.settings, db.products, db.movements, db.parties, async () => {
    const settings = await db.settings.get("main");
    return {
      version: 3 as const,
      exportedAt: new Date().toISOString(),
      settings: settings ?? undefined,
      products: await db.products.toArray(),
      movements: await db.movements.toArray(),
      parties: await db.parties.toArray(),
    };
  });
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
    (data.version !== 1 && data.version !== 2 && data.version !== 3) ||
    !validText(data.exportedAt, 100) ||
    !Array.isArray(data.products) ||
    !Array.isArray(data.movements) ||
    data.products.length > 100_000 ||
    data.movements.length > 1_000_000 ||
    (data.parties != null && !Array.isArray(data.parties))
  ) {
    throw new Error("Fichier de sauvegarde invalide");
  }
  if (
    data.settings != null &&
    (!isObject(data.settings) ||
      !validText(data.settings.businessName, 500) ||
      !validNumber(data.settings.vatRate, { min: 0 }))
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
          !/^data:image\/(jpeg|png|webp);base64,/i.test(value.photo)))
    ) {
      throw new Error("Une fiche article de la sauvegarde est invalide.");
    }
    const reference = value.reference.trim().toLocaleLowerCase("fr");
    if (productIds.has(value.id) || references.has(reference)) {
      throw new Error("La sauvegarde contient des articles en double.");
    }
    productIds.add(value.id);
    references.add(reference);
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
    entree: new Set(["achat", "livraison", "retour", "inventaire", "autre"]),
    sortie: new Set(["vente", "perte", "inventaire", "autre"]),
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
      Number.isNaN(new Date(value.date).getTime())
    ) {
      throw new Error("Un mouvement de la sauvegarde est invalide.");
    }
    if (value.partyId != null && (!validText(value.partyId, 200) || !partyIds.has(value.partyId))) {
      throw new Error("Un mouvement référence un client ou fournisseur absent.");
    }
    if (
      data.version === 3 &&
      (!validNumber(value.unitPriceCents, { integer: true, min: 0 }) ||
        !validNumber(value.unitCostCents, { integer: true, min: 0 }) ||
        !validNumber(value.vatRate, { min: 0 }))
    ) {
      throw new Error("Un mouvement récent ne contient pas ses données financières historiques.");
    }
    if (movementIds.has(value.id)) throw new Error("La sauvegarde contient des mouvements en double.");
    movementIds.add(value.id);
  }
}

export async function importBackup(value: unknown) {
  assertBackup(value);
  const data = value;
  const parties = (Array.isArray(data.parties) ? data.parties : []).map((party) => ({
    ...party,
    nameNormalized: party.name.trim().replace(/\s+/g, " ").toLocaleLowerCase("fr"),
  }));
  const products = data.products.map(normalizeProduct);
  const productsById = new Map(products.map((product) => [product.id, product]));
  const partiesById = new Map(parties.map((party) => [party.id, party]));
  const settings = data.settings ? withSettings({}, data.settings) : undefined;
  const movements = data.movements.map((move) =>
    normalizeMovement(
      move,
      productsById.get(move.productId),
      move.partyId ? partiesById.get(move.partyId) : undefined,
      settings,
      data.version,
    ),
  );
  const sequenceByYear = new Map<number, number>();
  for (const movement of [...movements].sort((a, b) => a.date.localeCompare(b.date))) {
    if (movement.type !== "sortie" || movement.reason !== "vente") continue;
    const year = new Date(movement.date).getFullYear();
    const next = (sequenceByYear.get(year) ?? 0) + 1;
    sequenceByYear.set(year, next);
    movement.receiptNumber ??= formatReceiptNumber(year, next);
  }
  await db.transaction("rw", db.products, db.movements, db.settings, db.parties, async () => {
    await db.products.clear();
    await db.movements.clear();
    await db.settings.clear();
    await db.parties.clear();
    if (products.length) await db.products.bulkAdd(products);
    if (movements.length) await db.movements.bulkAdd(movements);
    if (parties.length) await db.parties.bulkAdd(parties);
    if (settings) await db.settings.put(settings);
  });
  bumpInventory();
}

export async function resetAll() {
  await db.transaction("rw", db.products, db.movements, db.settings, db.parties, async () => {
    await db.products.clear();
    await db.movements.clear();
    await db.settings.clear();
    await db.parties.clear();
  });
  bumpInventory();
}
