import { dateForSale } from "@/lib/closures";
import { commissionCents, paidTtcCents } from "@/lib/consignment";
import { bumpInventory, db } from "@/lib/db";
import { newId, nowIso } from "@/lib/format";
import { mainMethod, resolvePayments, type PaymentPartInput } from "@/lib/payments";
import { nextReceiptNumber } from "@/lib/receipts";
import { deliveryOf } from "@/lib/settlement";
import { stockOf } from "@/lib/stock";
import { saleVat, vatRateOf } from "@/lib/vat";
import type { DeliveryStatus, Movement, Party, PaymentMethod, Sale } from "@/lib/types";

export type SaleLineInput = {
  productId: string;
  quantity: number;
  unitPrice: number;
  note?: string;
};

export type SaveSaleInput = {
  lines: SaleLineInput[];
  date: string;
  partyId?: string;
  /** Name typed for a client not yet in the address book: the client card is created with the sale. */
  customerName?: string;
  paymentMethod: PaymentMethod;
  paymentReference?: string;
  /** Several methods the same day; absent or empty = the single paymentMethod above. */
  payments?: PaymentPartInput[];
  deliveryStatus: DeliveryStatus;
  deliveryPlannedAt?: string;
  deliveryAddress?: string;
  deliveryFee?: number;
  deliveryNote?: string;
  note?: string;
  reservationId?: string;
};

const normalizeName = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");

/** Existing client with this name (case and spaces ignored), or a new client card. Runs inside the sale transaction. */
async function findOrCreateClient(rawName: string | undefined): Promise<Party | undefined> {
  const name = (rawName ?? "").trim().replace(/\s+/g, " ");
  if (!name) return undefined;
  const key = normalizeName(name);
  const clients = await db.parties.where("kind").equals("client").toArray();
  const known = clients.find((item) => normalizeName(item.name) === key);
  if (known) return known;
  const stamp = nowIso();
  const party: Party = {
    id: newId(),
    kind: "client",
    name,
    nameNormalized: key,
    phone: "",
    email: "",
    address: "",
    note: "",
    createdAt: stamp,
    updatedAt: stamp,
  };
  await db.parties.add(party);
  return party;
}

export async function saveSale(input: SaveSaleInput): Promise<string> {
  if (!input.lines.length) throw new Error("Ajoutez au moins un article.");
  const merged = new Map<string, SaleLineInput>();
  for (const line of input.lines) {
    if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0) {
      throw new Error("Chaque quantité doit être un entier supérieur à zéro.");
    }
    if (!Number.isFinite(line.unitPrice) || line.unitPrice <= 0) {
      throw new Error("Chaque prix de vente doit être supérieur à zéro.");
    }
    const previous = merged.get(line.productId);
    merged.set(line.productId, previous ? { ...line, quantity: previous.quantity + line.quantity } : line);
  }
  const date = new Date(input.date);
  if (Number.isNaN(date.getTime())) throw new Error("La date est invalide.");
  let saleId = "";
  await db.transaction(
    "rw",
    [db.products, db.movements, db.parties, db.settings, db.sales, db.reservations, db.restorationCosts, db.closures],
    async () => {
      const allMovements = await db.movements.toArray();
      const closingOn = (await db.settings.get("main"))?.closeDays === true;
      const saleDate = dateForSale(date.toISOString(), closingOn, closingOn ? await db.closures.toArray() : [], new Date());
      const products = await db.products.bulkGet([...merged.keys()]);
      const reservations = await db.reservations.where("status").equals("active").toArray();
      const converted = input.reservationId
        ? reservations.find((item) => item.id === input.reservationId)
        : undefined;
      if (input.reservationId && !converted) throw new Error("Cette réservation n’est plus active.");
      if (converted) {
        if (input.partyId && input.partyId !== converted.partyId) {
          throw new Error("La réservation appartient à un autre client.");
        }
        const reservedLine = merged.get(converted.productId);
        if (!reservedLine || reservedLine.quantity < converted.quantity) {
          throw new Error("La vente doit reprendre la quantité réservée.");
        }
      }
      for (const line of merged.values()) {
        const product = products.find((item) => item?.id === line.productId);
        if (!product || product.archived === 1) throw new Error("Un article est introuvable ou archivé.");
        const physical = stockOf(product, allMovements).available;
        const reserved = reservations
          .filter((item) => item.productId === product.id && item.id !== converted?.id)
          .reduce((sum, item) => sum + item.quantity, 0);
        if (line.quantity > physical - reserved) {
          throw new Error(`${product.name} : ${Math.max(0, physical - reserved)} disponible à la vente.`);
        }
      }
      const settings = await db.settings.get("main");
      const party = input.partyId
        ? await db.parties.get(input.partyId)
        : await findOrCreateClient(input.customerName);
      const stamp = nowIso();
      saleId = newId();
      const receiptNumber = nextReceiptNumber(allMovements, saleDate);
      const sale: Sale = {
        id: saleId,
        receiptNumber,
        date: saleDate,
        partyId: party?.id,
        customerName: party?.name ?? "",
        customerAddress: party?.address ?? "",
        customerPhone: party?.phone ?? "",
        customerEmail: party?.email ?? "",
        paymentMethod: input.paymentMethod,
        paymentReference: input.paymentReference?.trim() ?? "",
        deliveryStatus: input.deliveryStatus,
        deliveryPlannedAt: input.deliveryPlannedAt || undefined,
        deliveryAddress: input.deliveryAddress?.trim() ?? party?.address ?? "",
        deliveryFeeCents: Math.max(0, Math.round((input.deliveryFee ?? 0) * 100)),
        deliveryNote: input.deliveryNote?.trim() ?? "",
        depositCents: converted?.depositCents ?? 0,
        // Delivery is a service: always the shop's rate, frozen like the lines.
        deliveryVatRate: vatRateOf(settings),
        businessName: settings?.businessName ?? "",
        businessOwnerName: settings?.ownerName ?? "",
        businessAddress: settings?.address ?? "",
        businessPhone: settings?.phone ?? "",
        businessSiret: settings?.siret ?? "",
        note: input.note?.trim() ?? "",
        status: "active",
        createdAt: stamp,
        updatedAt: stamp,
      };
      await db.sales.add(sale);
      // What the customer pays for the lines (full price, consigned pieces included).
      let goodsCents = 0;
      let firstLine: Movement | undefined;
      for (const line of merged.values()) {
        const product = products.find((item) => item?.id === line.productId)!;
        const restorationTotalCents = (await db.restorationCosts.where("productId").equals(product.id).toArray())
          .filter((item) => !item.voidedAt)
          .reduce((sum, item) => sum + item.amountCents, 0);
        const stock = stockOf(product, allMovements);
        const acquiredUnits = Math.max(1, product.initialStock + stock.entries);
        const restorationCents = Math.round(restorationTotalCents / acquiredUnits);
        // A consigned piece is not the shop's: no cost, and its commission is frozen on the line.
        const terms = product.consignment;
        const purchaseCents = terms ? 0 : Math.round(product.purchasePrice * 100);
        const movement: Movement = {
          id: newId(),
          saleId,
          productId: product.id,
          type: "sortie",
          reason: "vente",
          quantity: line.quantity,
          unitPrice: Math.round(line.unitPrice * 100) / 100,
          unitPriceCents: Math.round(line.unitPrice * 100),
          purchaseUnitCostCents: purchaseCents,
          restorationUnitCostCents: terms ? 0 : restorationCents,
          unitCostCents: terms ? 0 : purchaseCents + restorationCents,
          unitCost: terms ? 0 : (purchaseCents + restorationCents) / 100,
          // Rate and scheme of the article at sale time (a consigned piece keeps the shop's).
          ...saleVat(product, settings),
          pricesAreTtc: settings?.pricesAreTtc === 0 ? 0 : 1,
          receiptNumber,
          productReference: product.reference,
          productName: product.name,
          businessName: sale.businessName,
          businessOwnerName: sale.businessOwnerName,
          businessAddress: sale.businessAddress,
          businessPhone: sale.businessPhone,
          businessSiret: sale.businessSiret,
          date: sale.date,
          party: sale.customerName,
          partyId: sale.partyId,
          partyAddress: sale.customerAddress,
          partyPhone: sale.customerPhone,
          partyEmail: sale.customerEmail,
          note: line.note?.trim() ?? "",
          createdAt: stamp,
          updatedAt: stamp,
          migrationQuality: "exact",
        };
        // Commission on what the customer pays, TTC (a line may be typed HT).
        if (terms) movement.consignmentCommissionCents = commissionCents(terms, paidTtcCents(movement));
        await db.movements.add(movement);
        goodsCents += paidTtcCents(movement);
        firstLine ??= movement;
        const after = stockOf(product, [...allMovements, movement]).available;
        const stillReserved = reservations.some(
          (item) => item.productId === product.id && item.id !== converted?.id && item.expiresAt > stamp,
        );
        await db.products.update(product.id, {
          status: after <= 0 ? "vendu" : stillReserved ? "reserve" : product.status === "restauration" ? "restauration" : "en_stock",
          updatedAt: stamp,
        });
      }
      if (input.payments?.length) {
        // Split between several methods: the parts cover what is collected at the
        // counter. Throwing here rolls the whole sale back.
        // The first line tells whether the delivery fee was typed HT, as on the receipt.
        const dueCents = goodsCents + Math.round(deliveryOf(sale, firstLine).ttc * 100) - (sale.depositCents ?? 0);
        const payments = resolvePayments(input.payments, dueCents);
        await db.sales.update(saleId, { payments, paymentMethod: mainMethod(payments), paymentReference: "" });
      }
      if (converted) {
        await db.reservations.update(converted.id, {
          status: "converted",
          convertedSaleId: saleId,
          updatedAt: stamp,
        });
      }
    },
  );
  bumpInventory();
  return saleId;
}

export async function voidSale(id: string) {
  await db.transaction("rw", db.sales, db.movements, db.products, db.reservations, async () => {
    const sale = await db.sales.get(id);
    if (!sale || sale.status === "voided") return;
    const stamp = nowIso();
    const lines = await db.movements.where("saleId").equals(id).toArray();
    // The depositor's payout depends on this sale: it must be undone first.
    for (const product of await db.products.bulkGet([...new Set(lines.map((line) => line.productId))])) {
      if (product?.consignment?.paidAt) {
        throw new Error("Le déposant a déjà été payé pour ce meuble : annulez d'abord le reversement.");
      }
    }
    await db.sales.update(id, { status: "voided", voidedAt: stamp, updatedAt: stamp });
    for (const line of lines) await db.movements.update(line.id, { voidedAt: stamp, updatedAt: stamp });
    for (const productId of new Set(lines.map((line) => line.productId))) {
      const product = await db.products.get(productId);
      if (!product) continue;
      const movements = await db.movements.where("productId").equals(productId).toArray();
      await db.products.update(productId, {
        status: stockOf(product, movements).available <= 0 ? "vendu" : "en_stock",
        updatedAt: stamp,
      });
    }
    const converted = await db.reservations.filter((reservation) => reservation.convertedSaleId === id).toArray();
    for (const reservation of converted) {
      const activeAgain = reservation.expiresAt > stamp;
      await db.reservations.update(reservation.id, {
        status: activeAgain ? "active" : "expired",
        convertedSaleId: undefined,
        updatedAt: stamp,
      });
      if (activeAgain) {
        await db.products.update(reservation.productId, { status: "reserve", updatedAt: stamp });
      }
    }
  });
  bumpInventory();
}
