import { consignmentState } from "@/lib/consignment";
import { bumpInventory, db } from "@/lib/db";
import { bumpLanRefresh, isLanClient, lanRpc } from "@/lib/lanClient";
import { newId, nowIso } from "@/lib/format";
import { cleanSellerId, partySnapshot, settingsSnapshot, validDate, validPayment } from "@/lib/movements";
import { nextRegisterNumber } from "@/lib/purchaseRegister";
import { rayonOf } from "@/lib/rayons";
import { nextReference } from "@/lib/reference";
import type { Consignment, Movement, PaymentMethod, Product, SellerIdentity } from "@/lib/types";

/**
 * Deposits (dépôt-vente): pieces a depositor leaves for the shop to sell.
 * Each piece gets its own article (quantity 1, no purchase price) and its own
 * numbered line in the purchase register, through an entree/"depot" movement.
 * Payouts and returns are written on the article's `consignment`.
 */

export type DepositLineInput = {
  name: string;
  category: string;
  /** Sale price (euros). */
  salePrice: number;
  /** Shop commission in % of the price paid; exactly one of this and `net`. */
  commissionPercent?: number;
  /** Net promised to the depositor (euros). */
  net?: number;
  netGuaranteed?: boolean;
};

export type SaveDepositInput = {
  date: string;
  party: string;
  sellerId?: SellerIdentity;
  /** End of the contract, AAAA-MM-JJ. */
  endDate?: string;
  note?: string;
  lines: DepositLineInput[];
};

const TERMS_ERROR = "Indiquez une commission ou un net pour chaque pièce.";
const toCents = (euros: number) => Math.round(euros * 100);

/** Checked terms of one line, as stored on the article. */
function termsOf(line: DepositLineInput): Pick<Consignment, "commissionPercent" | "netCents" | "netGuaranteed"> {
  const hasPercent = typeof line.commissionPercent === "number";
  const hasNet = typeof line.net === "number";
  if (hasPercent === hasNet) throw new Error(TERMS_ERROR);
  if (hasPercent) {
    if (!(line.commissionPercent! >= 0 && line.commissionPercent! <= 100)) throw new Error(TERMS_ERROR);
    return { commissionPercent: line.commissionPercent };
  }
  // A net above the sale price would make the shop lose money on every sale.
  if (!(line.net! >= 0 && line.net! <= line.salePrice)) throw new Error(TERMS_ERROR);
  return { netCents: toCents(line.net!), ...(line.netGuaranteed ? { netGuaranteed: true } : {}) };
}

/** Records the deposit in one transaction and returns its `depositId`. */
export async function saveDeposit(input: SaveDepositInput): Promise<string> {
  if (isLanClient()) {
    const id = await lanRpc<string>("saveDeposit", input);
    bumpLanRefresh();
    return id;
  }
  if (!input.party.trim()) throw new Error("Indiquez le déposant.");
  if (!input.lines.length) throw new Error("Ajoutez au moins une pièce.");
  const terms = input.lines.map((line) => {
    if (!line.name.trim()) throw new Error("Chaque pièce doit avoir un nom.");
    if (!(line.salePrice > 0)) throw new Error("Chaque pièce doit avoir un prix de vente.");
    return termsOf(line);
  });
  const date = validDate(input.date);
  const sellerId = cleanSellerId(input.sellerId);
  const endDate = /^\d{4}-\d{2}-\d{2}$/.test(input.endDate ?? "") ? input.endDate : undefined;
  const depositId = newId();

  await db.transaction("rw", [db.products, db.movements, db.parties, db.settings], async () => {
    // Read inside the transaction so that numbers and references stay unique.
    const allMovements = await db.movements.toArray();
    const existing = await db.products.toArray();
    const shopSettings = await db.settings.get("main");
    // References handed out in this entry, so that two lines never get the same one.
    const taken: string[] = [];
    let registerNumber = nextRegisterNumber(allMovements);
    const party = await partySnapshot("deposant", input.party, sellerId);
    const snapshot = settingsSnapshot(shopSettings);
    const stamp = nowIso();
    for (const [index, line] of input.lines.entries()) {
      // Follows the shop's own numbering in the line's rayon.
      const reference = nextReference(existing, rayonOf(line.category, shopSettings), line.category, shopSettings, taken);
      taken.push(reference);
      const product: Product = {
        id: newId(),
        reference,
        referenceNormalized: reference.toLocaleLowerCase("fr"),
        name: line.name.trim(),
        description: "",
        category: line.category,
        // Not the shop's: no purchase price, so no stock value and no cost.
        purchasePrice: 0,
        salePrice: toCents(line.salePrice) / 100,
        initialStock: 0,
        alertThreshold: 0,
        photo: null,
        notes: "",
        status: "en_stock",
        consignment: { partyId: party!.id, depositId, ...terms[index], ...(endDate ? { endDate } : {}) },
        archived: 0,
        createdAt: stamp,
        updatedAt: stamp,
      };
      const movement: Movement = {
        id: newId(),
        productId: product.id,
        type: "entree",
        reason: "depot",
        quantity: 1,
        unitPrice: 0,
        unitPriceCents: 0,
        unitCost: 0,
        unitCostCents: 0,
        ...snapshot,
        registerNumber,
        depositId,
        productReference: reference,
        productName: product.name,
        date,
        party: party?.name ?? "",
        partyId: party?.id,
        partyAddress: party?.address ?? "",
        partyPhone: party?.phone ?? "",
        partyEmail: party?.email ?? "",
        note: input.note?.trim() ?? "",
        sellerId,
        createdAt: stamp,
        updatedAt: stamp,
        migrationQuality: "exact",
      };
      await db.products.add(product);
      await db.movements.add(movement);
      registerNumber += 1;
    }
  });
  bumpInventory();
  return depositId;
}

/** Loads a consigned article and its movements inside the current transaction. */
async function consigned(productId: string) {
  const product = await db.products.get(productId);
  if (!product?.consignment) throw new Error("Cette pièce n'est pas en dépôt-vente.");
  const movements = await db.movements.where("productId").equals(productId).toArray();
  return { product, terms: product.consignment, movements };
}

/** Records that the depositor was paid for a sold piece. */
export async function recordPayout(productId: string, cents: number, method?: PaymentMethod, now = new Date()) {
  if (isLanClient()) {
    await lanRpc("recordPayout", { productId, cents, method });
    bumpLanRefresh();
    return;
  }
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error("Le montant reversé doit être positif ou nul.");
  await db.transaction("rw", db.products, db.movements, async () => {
    const { product, terms, movements } = await consigned(productId);
    if (consignmentState(product, movements, now) !== "a_reverser") throw new Error("Cette pièce n'est pas à reverser.");
    await db.products.update(productId, {
      consignment: { ...terms, paidAt: now.toISOString(), paidCents: cents, paidMethod: validPayment(method) },
      updatedAt: nowIso(),
    });
  });
  bumpInventory();
}

/** Undoes a payout typed by mistake (or before cancelling the sale). */
export async function cancelPayout(productId: string) {
  if (isLanClient()) {
    await lanRpc("cancelPayout", { productId });
    bumpLanRefresh();
    return;
  }
  await db.transaction("rw", db.products, db.movements, async () => {
    const { terms } = await consigned(productId);
    const rest = { ...terms };
    delete rest.paidAt;
    delete rest.paidCents;
    delete rest.paidMethod;
    await db.products.update(productId, { consignment: rest, updatedAt: nowIso() });
  });
  bumpInventory();
}

/** Hands an unsold piece back to its depositor: out of stock, archived. */
export async function returnToDepositor(productId: string, now = new Date()) {
  if (isLanClient()) {
    await lanRpc("returnToDepositor", { productId });
    bumpLanRefresh();
    return;
  }
  await db.transaction("rw", db.products, db.movements, db.settings, db.reservations, async () => {
    const { product, terms, movements } = await consigned(productId);
    const state = consignmentState(product, movements, now);
    if (state !== "en_depot" && state !== "echu") throw new Error("Cette pièce ne peut plus être rendue.");
    // An active reservation would be left on an archived piece.
    const reserved = await db.reservations.where("productId").equals(productId).filter((item) => item.status === "active").count();
    if (reserved) throw new Error("Cette pièce est réservée : annulez d'abord la réservation.");
    const stamp = now.toISOString();
    await db.movements.add({
      id: newId(),
      productId,
      type: "sortie",
      reason: "restitution",
      quantity: 1,
      unitPrice: 0,
      unitPriceCents: 0,
      unitCost: 0,
      unitCostCents: 0,
      ...settingsSnapshot(await db.settings.get("main")),
      productReference: product.reference,
      productName: product.name,
      date: stamp,
      party: movements.find((move) => move.reason === "depot")?.party ?? "",
      partyId: terms.partyId,
      note: "",
      createdAt: stamp,
      updatedAt: stamp,
      migrationQuality: "exact",
    });
    await db.products.update(productId, {
      consignment: { ...terms, returnedAt: stamp },
      status: "vendu",
      archived: 1,
      updatedAt: stamp,
    });
  });
  bumpInventory();
}
