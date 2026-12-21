import { cleanExtra } from "@/lib/customFields";
import { bumpInventory, db } from "@/lib/db";
import { fromDateInput, newId, nowIso, parseAmount, parseQty } from "@/lib/format";
import { bumpLanRefresh, isLanClient, lanRpc } from "@/lib/lanClient";
import { settingsSnapshot } from "@/lib/movements";
import { forgetPhoto, photoIdsOf, rememberPhoto } from "@/lib/photos";
import { nextRegisterNumber } from "@/lib/purchaseRegister";
import { normalizeReference } from "@/lib/reference";
import { nextStatus } from "@/lib/status";
import { stockOf } from "@/lib/stock";
import { vatFieldsOf } from "@/lib/vat";
import type { CustomField, Movement, Party, Product, Settings } from "@/lib/types";
import type { FormPhoto, ProductFormState } from "@/components/product/productFormState";

export type SaveProductInput = {
  form: ProductFormState;
  referenceValue: string;
  existing?: Product;
  products: Product[];
  parties: Party[];
  historyCount: number;
  availableStock?: number;
  settings?: Settings;
  photos: FormPhoto[];
  customFields: CustomField[];
};

/** Writes new photos and deletes removed ones inside the surrounding Dexie transaction. */
async function syncPhotos(existing: Product | undefined, photos: FormPhoto[], productId: string, stamp: string) {
  const keep = new Set(photos.map((item) => item.id));
  const removed = existing ? photoIdsOf(existing).filter((id) => !keep.has(id)) : [];
  for (const photo of photos.filter((item) => item.isNew)) {
    await db.photos.put({ id: photo.id, productId, dataUrl: photo.dataUrl, createdAt: stamp });
  }
  if (removed.length) await db.photos.bulkDelete(removed);
  removed.forEach(forgetPhoto);
}

/**
 * Validates and persists an article (create or update), its gallery photos,
 * and an optional initial purchase movement inside a single transaction.
 */
export async function saveProductForm({
  form,
  referenceValue,
  existing,
  products,
  parties,
  historyCount,
  availableStock,
  settings,
  photos,
  customFields,
}: SaveProductInput): Promise<Product> {
  if (isLanClient()) {
    const saved = await lanRpc<Product>("saveProductFormLan", {
      form,
      referenceValue,
      existingId: existing?.id,
      photos: photos.map((item) =>
        item.isNew ? { id: item.id, isNew: true, dataUrl: item.dataUrl } : { id: item.id, isNew: false },
      ),
    });
    bumpLanRefresh();
    return saved;
  }
  const name = form.name.trim();
  if (!name) throw new Error("Le nom est obligatoire.");

  const reference = normalizeReference(referenceValue);
  if (!reference) throw new Error("La référence est obligatoire.");

  const duplicate = products.some(
    (item) => normalizeReference(item.reference) === reference && item.id !== existing?.id,
  );
  if (duplicate) throw new Error("Cette référence existe déjà.");

  const purchasePrice = parseAmount(form.purchasePrice);
  const salePrice = parseAmount(form.salePrice);
  if (purchasePrice < 0 || salePrice < 0 || (!form.purchasePrice.trim() && !form.salePrice.trim())) {
    throw new Error("Les prix doivent être des nombres positifs ou nuls.");
  }
  if (form.webPublished && salePrice <= 0) {
    throw new Error("Indiquez un prix de vente supérieur à 0 € avant de publier cet article en ligne.");
  }

  const stamp = nowIso();
  const payload: Product = {
    id: existing?.id ?? newId(),
    reference,
    referenceNormalized: reference.trim().replace(/\s+/g, " ").toLocaleLowerCase("fr"),
    name,
    description: form.description.trim(),
    category: form.category,
    purchasePrice,
    salePrice,
    initialStock:
      existing && historyCount > 0
        ? existing.initialStock
        : !existing && form.recordPurchase
          ? 0
          : Math.max(0, parseQty(form.initialStock)),
    alertThreshold: Math.max(0, parseQty(form.alertThreshold)),
    photo: null,
    photoIds: photos.map((item) => item.id),
    extra: cleanExtra(form.extra, customFields),
    notes: form.notes.trim(),
    widthCm: form.widthCm.trim() ? parseAmount(form.widthCm) : null,
    heightCm: form.heightCm.trim() ? parseAmount(form.heightCm) : null,
    depthCm: form.depthCm.trim() ? parseAmount(form.depthCm) : null,
    lengthCm: form.lengthCm.trim() ? parseAmount(form.lengthCm) : null,
    diameterCm: form.diameterCm.trim() ? parseAmount(form.diameterCm) : null,
    material: form.material.trim(),
    era: form.era.trim(),
    style: form.style.trim(),
    condition: form.condition as Product["condition"],
    storageLocation: form.storageLocation.trim(),
    provenance: form.provenance.trim(),
    supplierInvoiceNumber: form.supplierInvoiceNumber.trim(),
    status: nextStatus(
      form.status,
      existing && historyCount > 0
        ? availableStock ?? existing.initialStock
        : !existing && form.recordPurchase
          ? Math.max(0, parseQty(form.purchaseQuantity))
          : Math.max(0, parseQty(form.initialStock)),
    ),
    // Deposit terms are not edited here; keep them (and their payout) as they are.
    consignment: existing?.consignment,
    // Own VAT rate and scheme; "comme la boutique" stores neither.
    ...vatFieldsOf(form.vatChoice),
    webPublished: form.webPublished ? true : undefined,
    archived: existing?.archived ?? 0,
    createdAt: existing?.createdAt ?? stamp,
    updatedAt: stamp,
  };

  if (!existing && form.recordPurchase) {
    const quantity = parseQty(form.purchaseQuantity);
    if (quantity <= 0) throw new Error("La quantité achetée doit être supérieure à zéro.");
    const purchaseDate = fromDateInput(form.purchaseDate);
    if (!purchaseDate || Number.isNaN(new Date(purchaseDate).getTime())) {
      throw new Error("Indiquez une date d’achat valide.");
    }
    const supplier = form.supplierId ? parties.find((item) => item.id === form.supplierId) : undefined;
    const movement: Movement = {
      id: newId(),
      productId: payload.id,
      type: "entree",
      reason: "achat",
      quantity,
      unitPrice: purchasePrice,
      unitPriceCents: Math.round(purchasePrice * 100),
      unitCost: purchasePrice,
      unitCostCents: Math.round(purchasePrice * 100),
      date: purchaseDate,
      party: supplier?.name ?? "",
      partyId: supplier?.id,
      partyAddress: supplier?.address ?? "",
      partyPhone: supplier?.phone ?? "",
      partyEmail: supplier?.email ?? "",
      note: form.supplierInvoiceNumber.trim()
        ? `Facture fournisseur ${form.supplierInvoiceNumber.trim()}`
        : "",
      ...settingsSnapshot(settings),
      createdAt: stamp,
      updatedAt: stamp,
      migrationQuality: "exact",
    };
    await db.transaction("rw", db.products, db.movements, db.photos, async () => {
      await syncPhotos(existing, photos, payload.id, stamp);
      await db.products.add(payload);
      // Read inside the transaction so two purchases can never get the same register number.
      movement.registerNumber = nextRegisterNumber(await db.movements.toArray());
      await db.movements.add(movement);
    });
  } else {
    await db.transaction("rw", db.products, db.photos, async () => {
      await syncPhotos(existing, photos, payload.id, stamp);
      await db.products.put(payload);
    });
  }

  for (const photo of photos) {
    if (photo.isNew && photo.dataUrl) rememberPhoto(photo.id, photo.dataUrl);
  }
  bumpInventory();
  return payload;
}

/** Archives or restores an existing product and refreshes inventory listeners. */
export async function setProductArchived(productId: string, archived: boolean): Promise<void> {
  if (isLanClient()) {
    await lanRpc("setProductArchived", { productId, archived });
    bumpLanRefresh();
    return;
  }
  await db.products.update(productId, { archived: archived ? 1 : 0, updatedAt: nowIso() });
  bumpInventory();
}

export type LanPhotoInput = { id: string; isNew: boolean; dataUrl?: string };

/**
 * Host-side product save for LAN clients: reads fresh products, parties, movements,
 * settings, and existing product from Dexie, preserves unchanged photos without
 * caching non-data URLs, and only remembers newly uploaded data URLs.
 */
export async function saveProductFormLan(input: {
  form: ProductFormState;
  referenceValue: string;
  existingId?: string;
  photos: LanPhotoInput[];
}): Promise<Product> {
  const [products, parties, settings, existing, historyMoves] = await Promise.all([
    db.products.toArray(),
    db.parties.toArray(),
    db.settings.get("main"),
    input.existingId ? db.products.get(input.existingId) : Promise.resolve(undefined),
    input.existingId ? db.movements.where("productId").equals(input.existingId).toArray() : Promise.resolve([]),
  ]);
  const safePhotos: FormPhoto[] = [];
  for (const photo of input.photos) {
    if (photo.isNew) {
      if (!photo.dataUrl || !/^data:image\/(jpeg|png|webp);base64,/i.test(photo.dataUrl)) {
        throw new Error("Format de photo invalide.");
      }
      // Always mint a fresh photo ID on the host so a LAN client cannot overwrite another product's photo row.
      safePhotos.push({ id: newId(), isNew: true, dataUrl: photo.dataUrl });
    } else {
      safePhotos.push({ id: photo.id, isNew: false, dataUrl: "" });
    }
  }
  const availableStock = existing ? stockOf(existing, historyMoves).available : undefined;
  const saved = await saveProductForm({
    form: input.form,
    referenceValue: input.referenceValue,
    existing,
    products,
    parties,
    historyCount: historyMoves.length,
    availableStock,
    settings,
    photos: safePhotos,
    customFields: settings?.customFields ?? [],
  });
  return saved;
}
