import { bumpInventory, db } from "@/lib/db";
import { newId, nowIso } from "@/lib/format";
import { saveMovement } from "@/lib/movements";
import { upsertParty } from "@/lib/parties";
import { guessCategory, nextReference } from "@/lib/assistant/parse";
import { stockOf } from "@/lib/stock";
import type { MovementReason, MovementType, PartyKind, Product, ProductStatus } from "@/lib/types";

export type SaleInput = {
  productId: string;
  quantity: number;
  unitPrice: number;
  party: string;
  note?: string;
  date?: string;
};

export async function recordSale(input: SaleInput) {
  return saveMovement({
    productId: input.productId,
    type: "sortie",
    reason: "vente",
    quantity: input.quantity,
    unitPrice: input.unitPrice,
    date: input.date ?? nowIso(),
    party: input.party,
    note: input.note ?? "",
  });
}

export async function recordPurchase(input: SaleInput) {
  return saveMovement({
    productId: input.productId,
    type: "entree",
    reason: "achat",
    quantity: input.quantity,
    unitPrice: input.unitPrice,
    date: input.date ?? nowIso(),
    party: input.party,
    note: input.note ?? "",
  });
}

export async function createProductFromChat(input: {
  name: string;
  purchasePrice: number;
  salePrice: number;
  initialStock: number;
  category?: string;
  reference?: string;
}) {
  if (!input.name.trim()) throw new Error("Le nom de l’article est obligatoire.");
  if (
    !Number.isFinite(input.purchasePrice) ||
    input.purchasePrice < 0 ||
    !Number.isFinite(input.salePrice) ||
    input.salePrice < 0 ||
    !Number.isSafeInteger(input.initialStock) ||
    input.initialStock < 0
  ) {
    throw new Error("Les prix et le stock de l’article sont invalides.");
  }
  const existing = await db.products.toArray();
  const category = input.category || guessCategory(input.name);
  const reference =
    input.reference?.trim() ||
    nextReference(
      category,
      existing.map((item) => item.reference),
    );
  const referenceNormalized = reference.trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");
  if (existing.some((item) => (item.referenceNormalized ?? item.reference.toLocaleLowerCase("fr")) === referenceNormalized)) {
    throw new Error("Cette référence existe déjà.");
  }
  const stamp = nowIso();
  const product: Product = {
    id: newId(),
    reference,
    referenceNormalized,
    name: input.name.trim(),
    description: "",
    category,
    purchasePrice: input.purchasePrice,
    salePrice: input.salePrice,
    initialStock: input.initialStock,
    alertThreshold: 0,
    photo: null,
    notes: "",
    status: "en_stock",
    archived: 0,
    createdAt: stamp,
    updatedAt: stamp,
  };
  await db.products.add(product);
  bumpInventory();
  return product;
}

export async function patchProduct(id: string, patch: Partial<Product>) {
  if (
    (patch.purchasePrice != null && (!Number.isFinite(patch.purchasePrice) || patch.purchasePrice < 0)) ||
    (patch.salePrice != null && (!Number.isFinite(patch.salePrice) || patch.salePrice < 0))
  ) {
    throw new Error("Les prix doivent être positifs ou nuls.");
  }
  await db.products.update(id, { ...patch, updatedAt: nowIso() });
  bumpInventory();
}

export async function setProductStatus(id: string, status: ProductStatus) {
  const product = await db.products.get(id);
  if (!product) throw new Error("Article introuvable.");
  const movements = await db.movements.where("productId").equals(id).toArray();
  const available = stockOf(product, movements).available;
  if (status === "vendu" && available > 0) {
    throw new Error("Le statut vendu est déterminé automatiquement quand le stock atteint zéro.");
  }
  await patchProduct(id, { status });
}

export async function recordLedger(input: {
  productId: string;
  type: MovementType;
  reason: MovementReason;
  quantity: number;
  unitPrice: number;
  party: string;
  partyKind?: PartyKind;
  date?: string;
  note?: string;
}) {
  return saveMovement({
    productId: input.productId,
    type: input.type,
    reason: input.reason,
    quantity: input.quantity,
    unitPrice: input.unitPrice,
    date: input.date ?? nowIso(),
    party: input.party,
    note: input.note ?? "",
  });
}

export async function createPartyFromChat(input: {
  kind: PartyKind;
  name: string;
  phone?: string;
  address?: string;
}) {
  const stamp = nowIso();
  const existingId = await upsertParty(input.kind, input.name);
  if (!existingId) return null;
  if (input.phone || input.address) {
    await db.parties.update(existingId, {
      phone: input.phone?.trim() ?? "",
      address: input.address?.trim() ?? "",
      updatedAt: stamp,
    });
  }
  bumpInventory();
  return existingId;
}
