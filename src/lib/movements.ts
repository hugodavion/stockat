import { dateForSale } from "@/lib/closures";
import { bumpInventory, db } from "@/lib/db";
import { bumpLanRefresh, isLanClient, lanRpc } from "@/lib/lanClient";
import { newId, nowIso } from "@/lib/format";
import { nextRegisterNumber } from "@/lib/purchaseRegister";
import { nextReceiptNumber } from "@/lib/receipts";
import { asStatus, nextStatus } from "@/lib/status";
import { stockOf } from "@/lib/stock";
import { saleVat } from "@/lib/vat";
import type {
  Movement,
  MovementReason,
  MovementType,
  Party,
  PartyKind,
  PaymentMethod,
  SellerIdentity,
  Settings,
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
  paymentMethod?: PaymentMethod;
  /** Piece d'identite du vendeur (achat a un particulier, registre des achats). */
  sellerId?: SellerIdentity;
};

const PAYMENT_METHODS = new Set<PaymentMethod>(["especes", "cheque", "carte", "virement", "autre"]);

/**
 * VAT and shop details frozen on a movement, as every recorded movement has
 * them (a backup refuses a recent movement without its VAT rate).
 */
export function settingsSnapshot(settings: Settings | undefined) {
  return {
    vatRate: Number.isFinite(settings?.vatRate) ? settings!.vatRate : 20,
    pricesAreTtc: (settings?.pricesAreTtc === 0 ? 0 : 1) as 0 | 1,
    businessName: settings?.businessName ?? "",
    businessOwnerName: settings?.ownerName ?? "",
    businessAddress: settings?.address ?? "",
    businessPhone: settings?.phone ?? "",
    businessSiret: settings?.siret ?? "",
  };
}

/**
 * Deposit and return lines belong to the consignment tab: correcting or
 * voiding them from the journal would break the piece's register line,
 * stock or payout state.
 */
export const CONSIGNMENT_MOVE_ERROR = "Ce mouvement se gère depuis l'onglet Dépôt-vente.";

export function isConsignmentMove(move: Pick<Movement, "reason">): boolean {
  return move.reason === "depot" || move.reason === "restitution";
}

export function validPayment(value: unknown): PaymentMethod | undefined {
  return PAYMENT_METHODS.has(value as PaymentMethod) ? (value as PaymentMethod) : undefined;
}

export function cleanSellerId(value: SellerIdentity | undefined): SellerIdentity | undefined {
  if (!value) return undefined;
  const clean = (text: unknown) => (typeof text === "string" ? text.trim().slice(0, 200) : "");
  const out: SellerIdentity = {
    documentType: clean(value.documentType),
    documentNumber: clean(value.documentNumber),
    documentDate: clean(value.documentDate),
    documentAuthority: clean(value.documentAuthority),
    birth: clean(value.birth),
  };
  return Object.values(out).some(Boolean) ? out : undefined;
}

function requiredText(value: unknown, label: string) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${label} est obligatoire.`);
  }
  return value.trim();
}

export function validDate(value: string) {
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

export async function partySnapshot(
  kind: PartyKind,
  rawName: string,
  identity?: SellerIdentity,
): Promise<Party | undefined> {
  const name = rawName.trim().replace(/\s+/g, " ");
  if (!name) return undefined;
  const normalized = normalizeName(name);
  const existing = (await db.parties.where("kind").equals(kind).toArray()).find(
    (item) => normalizeName(item.name) === normalized,
  );
  if (existing) {
    if (identity) {
      await db.parties.update(existing.id, { identity, updatedAt: nowIso() });
      return { ...existing, identity };
    }
    return existing;
  }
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
    identity,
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
  if (isLanClient()) {
    const id = await lanRpc<string>("saveMovement", input);
    bumpLanRefresh();
    return id;
  }
  const productId = requiredText(input.productId, "L’article");
  const quantity = validQuantity(input.quantity);
  const unitPrice = validMoney(input.unitPrice);
  const enteredDate = validDate(input.date);
  if (!REASONS[input.type].includes(input.reason)) {
    throw new Error("Le motif ne correspond pas au type de mouvement.");
  }
  if (input.type === "sortie" && input.reason === "vente" && unitPrice <= 0) {
    throw new Error("Le prix de vente doit être supérieur à zéro.");
  }

  let savedId = "";
  await db.transaction(
    "rw",
    [db.products, db.movements, db.parties, db.settings, db.reservations, db.restorationCosts, db.closures],
    async () => {
      const product = await db.products.get(productId);
      if (!product) throw new Error("Article introuvable.");
      if (product.archived === 1) throw new Error("Un article archivé ne peut plus recevoir de mouvement.");

      const editing = input.editingId ? await db.movements.get(input.editingId) : undefined;
      if (input.editingId && !editing) throw new Error("Le mouvement à corriger est introuvable.");
      if (editing && isConsignmentMove(editing)) throw new Error(CONSIGNMENT_MOVE_ERROR);

      const allMovements = await db.movements.toArray();
      const activeMovements = allMovements.filter(
        (movement) => !movement.voidedAt && movement.id !== editing?.id,
      );
      const available = stockOf(product, activeMovements).available;
      if (input.type === "sortie" && quantity > available) {
        throw new Error(`Stock insuffisant : ${available} disponible${available > 1 ? "s" : ""}.`);
      }
      // Prevent editing an entry down below already-recorded exits (which would yield negative stock).
      if (input.type === "entree" && available + quantity < 0) {
        throw new Error("Cette correction rendrait le stock négatif au vu des sorties existantes.");
      }
      if (editing && editing.productId !== productId) {
        const oldProduct = await db.products.get(editing.productId);
        if (oldProduct && stockOf(oldProduct, activeMovements).available < 0) {
          throw new Error("Impossible de déplacer ce mouvement : le stock de l’ancien article deviendrait négatif.");
        }
      }
      const isSale = input.type === "sortie" && input.reason === "vente";
      if (isSale && product.consignment) {
        throw new Error("Cet article est en dépôt-vente : utilisez le bouton Vendre pour calculer la commission.");
      }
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
      // Only sales go to the receipts book: a purchase keeps its date.
      const closingOn = isSale && settings?.closeDays === true;
      const date = dateForSale(enteredDate, closingOn, closingOn ? await db.closures.toArray() : [], new Date());
      const kind: PartyKind = input.type === "entree" ? "fournisseur" : "client";
      const isPurchase = input.type === "entree" && input.reason === "achat";
      const sellerId = isPurchase ? cleanSellerId(input.sellerId) : undefined;
      const party = await partySnapshot(kind, input.party, sellerId);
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
        ...settingsSnapshot(settings),
        // A sale freezes the article's own rate and scheme; other movements keep the shop snapshot.
        // Correcting a sale of the same article keeps the VAT it was sold with.
        ...(isSale
          ? editing && editing.reason === "vente" && editing.productId === productId
            ? { vatRate: editing.vatRate, vatScheme: editing.vatScheme, purchaseVatRecoverable: editing.purchaseVatRecoverable }
            : saleVat(product, settings)
          : {}),
        receiptNumber: isSale ? nextReceiptNumber(allMovements, date) : undefined,
        registerNumber: isPurchase ? nextRegisterNumber(allMovements) : undefined,
        productReference: product.reference,
        productName: product.name,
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
        // A corrected object stays in its lot, so the register mention keeps counting it.
        lotId: editing?.lotId,
        paymentMethod: isPurchase ? validPayment(input.paymentMethod) : undefined,
        sellerId,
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
  if (isLanClient()) {
    await lanRpc("voidMovement", { id });
    bumpLanRefresh();
    return;
  }
  await db.transaction("rw", db.products, db.movements, async () => {
    const movement = await db.movements.get(id);
    if (!movement) throw new Error("Mouvement introuvable.");
    if (isConsignmentMove(movement)) throw new Error(CONSIGNMENT_MOVE_ERROR);
    if (movement.saleId) throw new Error("Annulez cette vente depuis la fiche du bon de vente.");
    if (movement.voidedAt) return;
    const product = await db.products.get(movement.productId);
    if (movement.reason === "vente" && product?.consignment?.paidAt) {
      throw new Error("Le reversement au déposant est déjà enregistré : cette vente ne peut plus être annulée.");
    }
    if (movement.type === "entree" && product) {
      const remaining = (await db.movements.where("productId").equals(movement.productId).toArray()).filter(
        (item) => !item.voidedAt && item.id !== id,
      );
      if (stockOf(product, remaining).available < 0) {
        throw new Error("Impossible d’annuler cette entrée : des sorties dépendent déjà de ce stock.");
      }
    }
    const now = nowIso();
    await db.movements.update(id, { voidedAt: now, updatedAt: now });
    await refreshStatus(movement.productId);
  });
  bumpInventory();
}
