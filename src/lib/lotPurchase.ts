import { bumpInventory, db } from "@/lib/db";
import { bumpLanRefresh, isLanClient, lanRpc } from "@/lib/lanClient";
import { newId, nowIso } from "@/lib/format";
import { splitUnitPrices } from "@/lib/lots";
import { cleanSellerId, partySnapshot, settingsSnapshot, validDate, validPayment } from "@/lib/movements";
import { nextRegisterNumber } from "@/lib/purchaseRegister";
import { rayonOf } from "@/lib/rayons";
import { nextReference } from "@/lib/reference";
import type { Movement, PaymentMethod, Product, SellerIdentity } from "@/lib/types";

/**
 * Lot purchase (débarras, succession): several objects bought from one seller
 * for one total price. Each object gets its own article and its own purchase
 * line in the register (with its own number), the price being split between
 * them. The purchases share a `lotId`, which is all a lot is.
 */

export type LotLineInput = {
  name: string;
  category: string;
  /** Planned sale price (euros), also used to split the total. */
  salePrice: number;
  quantity: number;
  /** Unit purchase price set by hand (euros). Used only when every line has one. */
  unitCost?: number;
};

export type SaveLotPurchaseInput = {
  date: string;
  party: string;
  sellerId?: SellerIdentity;
  paymentMethod?: PaymentMethod;
  /** Total paid for the whole lot (euros). */
  total: number;
  note?: string;
  lines: LotLineInput[];
};

const SUM_ERROR = "La somme des prix d’achat doit faire exactement le prix total.";

const toCents = (euros: number) => Math.round(euros * 100);

/** Unit cost of each line in cents: the prices set by hand, or the split of the total. */
function unitCosts(totalCents: number, lines: LotLineInput[]): number[] {
  if (lines.every((line) => line.unitCost != null)) {
    const units = lines.map((line) => toCents(line.unitCost!));
    if (units.some((unit) => !(unit >= 0))) throw new Error("Le prix doit être un nombre positif ou nul.");
    const sum = units.reduce((total, unit, index) => total + unit * lines[index].quantity, 0);
    if (sum !== totalCents) throw new Error(SUM_ERROR);
    return units;
  }
  const { unitCents, gapCents } = splitUnitPrices(
    totalCents,
    lines.map((line) => ({ weightCents: Math.max(0, toCents(line.salePrice)), quantity: line.quantity })),
  );
  if (gapCents !== 0) throw new Error(SUM_ERROR);
  return unitCents;
}

/** Records the lot in one transaction and returns its `lotId`. */
export async function saveLotPurchase(input: SaveLotPurchaseInput): Promise<string> {
  if (isLanClient()) {
    const id = await lanRpc<string>("saveLotPurchase", input);
    bumpLanRefresh();
    return id;
  }
  if (!input.lines.length) throw new Error("Ajoutez au moins un objet.");
  for (const line of input.lines) {
    if (!line.name.trim()) throw new Error("Chaque objet doit avoir un nom.");
    if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0) {
      throw new Error("Chaque quantité doit être un entier supérieur à zéro.");
    }
  }
  if (!(input.total >= 0)) throw new Error("Le prix total doit être positif ou nul.");
  const date = validDate(input.date);
  const units = unitCosts(toCents(input.total), input.lines);
  const sellerId = cleanSellerId(input.sellerId);
  const paymentMethod = validPayment(input.paymentMethod);
  const lotId = newId();

  await db.transaction("rw", [db.products, db.movements, db.parties, db.settings], async () => {
    // Read inside the transaction so that numbers and references stay unique.
    const allMovements = await db.movements.toArray();
    const existing = await db.products.toArray();
    const shopSettings = await db.settings.get("main");
    // References handed out in this entry, so that two lines never get the same one.
    const taken: string[] = [];
    let registerNumber = nextRegisterNumber(allMovements);
    const party = await partySnapshot("fournisseur", input.party, sellerId);
    const snapshot = settingsSnapshot(shopSettings);
    const stamp = nowIso();
    for (const [index, line] of input.lines.entries()) {
      // Follows the shop's own numbering in the line's rayon.
      const reference = nextReference(existing, rayonOf(line.category, shopSettings), line.category, shopSettings, taken);
      taken.push(reference);
      const unitCents = units[index];
      const product: Product = {
        id: newId(),
        reference,
        referenceNormalized: reference.toLocaleLowerCase("fr"),
        name: line.name.trim(),
        description: "",
        category: line.category,
        purchasePrice: unitCents / 100,
        salePrice: Math.max(0, toCents(line.salePrice)) / 100,
        // The stock comes from the purchase below, as for a single purchase.
        initialStock: 0,
        alertThreshold: 0,
        photo: null,
        notes: "",
        status: "en_stock",
        archived: 0,
        createdAt: stamp,
        updatedAt: stamp,
      };
      const movement: Movement = {
        id: newId(),
        productId: product.id,
        type: "entree",
        reason: "achat",
        quantity: line.quantity,
        unitPrice: unitCents / 100,
        unitPriceCents: unitCents,
        unitCost: unitCents / 100,
        unitCostCents: unitCents,
        ...snapshot,
        registerNumber,
        lotId,
        productReference: reference,
        productName: product.name,
        date,
        party: party?.name ?? "",
        partyId: party?.id,
        partyAddress: party?.address ?? "",
        partyPhone: party?.phone ?? "",
        partyEmail: party?.email ?? "",
        note: input.note?.trim() ?? "",
        paymentMethod,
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
  return lotId;
}
