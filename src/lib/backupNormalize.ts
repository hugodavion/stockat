import { newId } from "@/lib/format";
import { formatReceiptNumber } from "@/lib/receipts";
import { asStatus } from "@/lib/status";
import type { BackupFile } from "@/lib/backupValidation";
import type { Movement, Party, Photo, Product, Sale, Settings } from "@/lib/types";

/** Settings without what belongs to this computer only (the articles layout). */
export function withoutLocalPreferences(settings: Settings): Settings {
  const copy = { ...settings };
  delete copy.articlesView;
  return copy;
}

export function normalizeParties(rawParties: Party[] | undefined): Party[] {
  return (Array.isArray(rawParties) ? rawParties : []).map((party) => ({
    ...party,
    nameNormalized: party.name.trim().replace(/\s+/g, " ").toLocaleLowerCase("fr"),
  }));
}

export function normalizeProduct(product: Product): Product {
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
    webPublished: product.webPublished === true ? true : undefined,
  };
}

export function normalizeMovement(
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

/** Rebuilds Sale rows for pre-v4 backups and guarantees non-negative integer cents. */
export function normalizeSales(rawSales: Sale[] | undefined, movements: Movement[]): Sale[] {
  const source = Array.isArray(rawSales)
    ? rawSales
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

  return source.map((sale) => {
    const deliveryFeeCents = sale.deliveryFeeCents ?? 0;
    const depositCents = sale.depositCents ?? 0;
    return {
      ...sale,
      deliveryFeeCents: Number.isSafeInteger(deliveryFeeCents) && deliveryFeeCents >= 0 ? deliveryFeeCents : 0,
      depositCents: Number.isSafeInteger(depositCents) && depositCents >= 0 ? depositCents : 0,
    };
  });
}

/** Links legacy sale movements to their reconstructed Sale and fills missing receipt numbers. */
export function linkLegacySalesAndReceipts(movements: Movement[]) {
  const saleByMovement = new Map(
    movements
      .filter((move) => move.type === "sortie" && move.reason === "vente")
      .map((move) => [move.id, move.saleId ?? `legacy-sale:${move.id}`]),
  );
  for (const move of movements) {
    if (!move.saleId && saleByMovement.has(move.id)) move.saleId = saleByMovement.get(move.id);
  }
  const sequenceByYear = new Map<number, number>();
  for (const movement of [...movements].sort((a, b) => a.date.localeCompare(b.date))) {
    if (movement.type !== "sortie" || movement.reason !== "vente") continue;
    const year = new Date(movement.date).getFullYear();
    const next = (sequenceByYear.get(year) ?? 0) + 1;
    sequenceByYear.set(year, next);
    movement.receiptNumber ??= formatReceiptNumber(year, next);
  }
}

/**
 * Collects photos to restore from embedded v5 exports, desktop backup files,
 * or legacy v1–v4 inline product photos (dropping any missing photo safely).
 */
export async function collectPhotos(products: Product[], embedded: Photo[]): Promise<Photo[]> {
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
