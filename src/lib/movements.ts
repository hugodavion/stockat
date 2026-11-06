import { bumpInventory, db } from "@/lib/db";
import { newId, nowIso } from "@/lib/format";
import { nextReceiptNumber } from "@/lib/receipts";
import { asStatus, nextStatus } from "@/lib/status";
import { stockOf } from "@/lib/stock";
import type {
  Movement,
  MovementReason,
  MovementType,
  Party,
  PartyKind,
} from "@/lib/types";

const REASONS: Record<MovementType, MovementReason[]> = {
  entree: ["achat", "livraison", "retour", "inventaire", "autre"],
  sortie: ["vente", "perte", "inventaire", "autre"],
};

export type SaveMovementInput = {
  editingId?: string;
  productId: string;
  type: MovementType;
  reason: MovementReason;
  quantity: number;
  unitPrice: number;
  date: string;
  party: string;
  note: string;
};

function requiredText(value: unknown, label: string) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${label} est obligatoire.`);
  }
  return value.trim();
}

function validDate(value: string) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) throw new Error("La date est invalide.");
  return date.toISOString();
}

function validMoney(value: number) {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error("Le prix doit être un nombre positif ou nul.");
  }
  return Math.round(value * 100) / 100;
}

function validQuantity(value: number) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error("La quantité doit être un nombre entier supérieur à zéro.");
  }
  return value;
}

function normalizeName(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");
}

async function partySnapshot(kind: PartyKind, rawName: string): Promise<Party | undefined> {
  const name = rawName.trim().replace(/\s+/g, " ");
  if (!name) return undefined;
  const normalized = normalizeName(name);
  const existing = (await db.parties.where("kind").equals(kind).toArray()).find(
    (item) => normalizeName(item.name) === normalized,
  );
  if (existing) return existing;
  const now = nowIso();
  const party: Party = {
    id: newId(),
    kind,
    name,
    nameNormalized: normalized,
    phone: "",
    email: "",
    address: "",
    note: "",
    createdAt: now,
    updatedAt: now,
  };
  await db.parties.add(party);
  return party;
}

async function refreshStatus(productId: string) {
  const product = await db.products.get(productId);
  if (!product) return;
  const movements = await db.movements.where("productId").equals(productId).toArray();
  const available = stockOf(product, movements).available;
  const status = nextStatus(asStatus(product.status), available);
  if (status !== product.status) {
    await db.products.update(productId, { status, updatedAt: nowIso() });
  }
}

export async function saveMovement(input: SaveMovementInput): Promise<string> {
  const productId = requiredText(input.productId, "L’article");
  const quantity = validQuantity(input.quantity);
  const unitPrice = validMoney(input.unitPrice);
  const date = validDate(input.date);
  if (!REASONS[input.type].includes(input.reason)) {
    throw new Error("Le motif ne correspond pas au type de mouvement.");
  }
  if (input.type === "sortie" && input.reason === "vente" && unitPrice <= 0) {
    throw new Error("Le prix de vente doit être supérieur à zéro.");
  }

  let savedId = "";
  await db.transaction(
    "rw",
    [db.products, db.movements, db.parties, db.settings, db.reservations, db.restorationCosts],
    async () => {
      const product = await db.products.get(productId);
      if (!product) throw new Error("Article introuvable.");
      if (product.archived === 1) throw new Error("Un article archivé ne peut plus recevoir de mouvement.");

      const editing = input.editingId ? await db.movements.get(input.editingId) : undefined;
      if (input.editingId && !editing) throw new Error("Le mouvement à corriger est introuvable.");

      const allMovements = await db.movements.toArray();
      const activeMovements = allMovements.filter(
        (movement) => !movement.voidedAt && movement.id !== editing?.id,
      );
      const available = stockOf(product, activeMovements).available;
      if (input.type === "sortie" && quantity > available) {
        throw new Error(`Stock insuffisant : ${available} disponible${available > 1 ? "s" : ""}.`);
      }
      const isSale = input.type === "sortie" && input.reason === "vente";
      if (isSale) {
        const reserved = (await db.reservations.where("status").equals("active").toArray())
          .filter((item) => item.productId === product.id && item.expiresAt > nowIso())
          .reduce((sum, item) => sum + item.quantity, 0);
        const sellable = Math.max(0, available - reserved);
        if (quantity > sellable) {
          throw new Error(`${product.name} : ${sellable} disponible à la vente.`);
        }
      }

      const settings = await db.settings.get("main");
      const kind: PartyKind = input.type === "entree" ? "fournisseur" : "client";
      const party = await partySnapshot(kind, input.party);
      const now = nowIso();
      if (editing) {
        await db.movements.update(editing.id, { voidedAt: now, updatedAt: now });
      }

      savedId = newId();
      const restorationTotalCents = isSale
        ? (await db.restorationCosts.where("productId").equals(product.id).toArray())
            .filter((item) => !item.voidedAt)
            .reduce((sum, item) => sum + item.amountCents, 0)
        : 0;
      const acquiredUnits = Math.max(1, product.initialStock + stockOf(product, activeMovements).entries);
      const restorationCents = isSale ? Math.round(restorationTotalCents / acquiredUnits) : 0;
      const purchaseCents = isSale ? Math.round(validMoney(product.purchasePrice) * 100) : 0;
      const movement: Movement = {
        id: savedId,
        productId,
        type: input.type,
        reason: input.reason,
        quantity,
        unitPrice,
        unitPriceCents: Math.round(unitPrice * 100),
        purchaseUnitCostCents: isSale ? purchaseCents : undefined,
        restorationUnitCostCents: isSale ? restorationCents : undefined,
        unitCost: isSale ? (purchaseCents + restorationCents) / 100 : 0,
        unitCostCents: isSale ? purchaseCents + restorationCents : 0,
        vatRate: Number.isFinite(settings?.vatRate) ? settings!.vatRate : 20,
        pricesAreTtc: settings?.pricesAreTtc === 0 ? 0 : 1,
        receiptNumber: isSale ? nextReceiptNumber(allMovements, date) : undefined,
        productReference: product.reference,
        productName: product.name,
        businessName: settings?.businessName ?? "",
        businessOwnerName: settings?.ownerName ?? "",
        businessAddress: settings?.address ?? "",
        businessPhone: settings?.phone ?? "",
        businessSiret: settings?.siret ?? "",
        date,
        party: party?.name ?? "",
        partyId: party?.id,
        partyAddress: party?.address ?? "",
        partyPhone: party?.phone ?? "",
        partyEmail: party?.email ?? "",
        note: input.note.trim(),
        createdAt: now,
        updatedAt: now,
        reversalOfId: editing?.id,
        migrationQuality: "exact",
      };
      await db.movements.add(movement);
      await refreshStatus(productId);
      if (editing && editing.productId !== productId) await refreshStatus(editing.productId);
    },
  );
  bumpInventory();
  return savedId;
}

export async function voidMovement(id: string) {
  await db.transaction("rw", db.products, db.movements, async () => {
    const movement = await db.movements.get(id);
    if (!movement) throw new Error("Mouvement introuvable.");
    if (movement.voidedAt) return;
    const now = nowIso();
    await db.movements.update(id, { voidedAt: now, updatedAt: now });
    await refreshStatus(movement.productId);
  });
  bumpInventory();
}
