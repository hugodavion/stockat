import { shopSale } from "@/lib/consignment";
import type {
  InventoryStats,
  MarginMode,
  MonthPoint,
  Movement,
  Product,
  ProductRow,
  Reservation,
  RestorationCost,
  Sale,
} from "@/lib/types";
import { formatMonth, isSameMonth, isSameYear, monthKey } from "@/lib/format";
import { addMargins, EMPTY_MARGINS, pickMargin, saleMargins, type MarginSet } from "@/lib/margin";
import { deliveryOf } from "@/lib/settlement";
import type { SchemeSettings } from "@/lib/vat";

export function stockOf(product: Product, movements: Movement[]) {
  let entries = 0;
  let exits = 0;
  for (const move of movements) {
    if (move.productId !== product.id || move.voidedAt) continue;
    if (move.type === "entree") entries += move.quantity;
    else exits += move.quantity;
  }
  const available = product.initialStock + entries - exits;
  return { entries, exits, available };
}

/**
 * Entrees / sorties par article et date d'arrivee en stock, en un seul
 * passage chronologique sur le journal (auparavant le journal etait relu
 * pour chaque article).
 */
function flowsByProduct(products: Product[], movements: Movement[]) {
  const flows = new Map<string, { entries: number; exits: number; level: number; since: string | null }>();
  for (const product of products) {
    flows.set(product.id, {
      entries: 0,
      exits: 0,
      level: product.initialStock,
      since: product.initialStock > 0 ? product.createdAt : null,
    });
  }
  const ordered = movements
    .filter((move) => !move.voidedAt && flows.has(move.productId))
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  const seen = new Set<string>();
  for (const move of ordered) {
    const flow = flows.get(move.productId)!;
    // Fiche creee apres coup (achat saisi a une date passee) : le stock
    // d'ouverture existait au moins depuis le premier mouvement.
    if (!seen.has(move.productId)) {
      seen.add(move.productId);
      if (flow.level > 0 && flow.since && move.date < flow.since) flow.since = move.date;
    }
    const before = flow.level;
    if (move.type === "entree") {
      flow.entries += move.quantity;
      flow.level += move.quantity;
    } else {
      flow.exits += move.quantity;
      flow.level -= move.quantity;
    }
    if (before <= 0 && flow.level > 0) flow.since = move.date;
    else if (flow.level <= 0) flow.since = null;
  }
  return flows;
}

/** Nombre de jours entiers depuis une date ISO. */
export function daysSince(iso: string | null | undefined, now = new Date()): number | null {
  if (!iso) return null;
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return null;
  return Math.max(0, Math.floor((now.getTime() - time) / 86_400_000));
}

export const DEFAULT_DORMANT_DAYS = 180;

export function buildRows(
  products: Product[],
  movements: Movement[],
  includeArchived = false,
  reservations: Reservation[] = [],
  restorationCosts: RestorationCost[] = [],
): ProductRow[] {
  const kept = products.filter((product) => includeArchived || product.archived === 0);
  const flows = flowsByProduct(kept, movements);
  const now = new Date().toISOString();
  const reserved = new Map<string, number>();
  for (const item of reservations) {
    if (item.status !== "active" || item.expiresAt <= now) continue;
    reserved.set(item.productId, (reserved.get(item.productId) ?? 0) + item.quantity);
  }
  const restoration = new Map<string, number>();
  for (const item of restorationCosts) {
    if (item.voidedAt) continue;
    restoration.set(item.productId, (restoration.get(item.productId) ?? 0) + item.amountCents / 100);
  }
  return kept
    .map((product) => {
      const flow = flows.get(product.id);
      const entries = flow?.entries ?? 0;
      const exits = flow?.exits ?? 0;
      const available = product.initialStock + entries - exits;
      const reservedQuantity = reserved.get(product.id) ?? 0;
      return {
        ...product,
        entries,
        exits,
        available,
        status: product.status ?? "en_stock",
        isOut: available <= 0,
        isAlert:
          product.alertThreshold > 0 && available <= product.alertThreshold,
        stockValue: available * product.purchasePrice,
        saleValue: available * product.salePrice,
        potentialMargin: (product.salePrice - product.purchasePrice) * available,
        inStockSince: available > 0 ? flow?.since ?? product.createdAt : null,
        restorationCost: restoration.get(product.id) ?? 0,
        reservedQuantity,
        sellable: Math.max(0, available - reservedQuantity),
      };
    })
    .sort((a, b) => a.reference.localeCompare(b.reference, "fr"));
}

export function saleCost(move: Movement, products: Product[] | Map<string, Product>): number {
  if (move.voidedAt || move.type !== "sortie" || move.reason !== "vente") return 0;
  if (Number.isSafeInteger(move.unitCostCents)) return ((move.unitCostCents ?? 0) * move.quantity) / 100;
  if (Number.isFinite(move.unitCost)) return (move.unitCost ?? 0) * move.quantity;
  const product =
    products instanceof Map ? products.get(move.productId) : products.find((item) => item.id === move.productId);
  return (product?.purchasePrice ?? 0) * move.quantity;
}

export function saleRevenue(sold: Movement): number {
  if (sold.voidedAt || sold.type !== "sortie" || sold.reason !== "vente") return 0;
  // A consigned piece brings the shop only its commission.
  const move = shopSale(sold);
  return Number.isSafeInteger(move.unitPriceCents)
    ? ((move.unitPriceCents ?? 0) * move.quantity) / 100
    : move.unitPrice * move.quantity;
}

/**
 * Frais de livraison : une prestation sans cout d'achat. Comme avant, ils
 * comptent entierement dans la marge historique (montant saisi) ; pour les
 * autres lectures on prend le TTC ou le HT (la TVA sur marge ne s'applique
 * pas a une prestation de livraison : TVA normale).
 */
export function deliveryMargins(delivery: ReturnType<typeof deliveryOf>): MarginSet {
  return {
    entered: delivery.entered,
    ttc: delivery.ttc,
    ht: delivery.ht,
    vatOnMargin: delivery.ht,
    vatDueOnMargin: 0,
  };
}

/**
 * The "Livraison" row of a sale in the turnover detail: the fee as typed, its
 * TTC, and the margin in the chosen reading, the same one the totals count.
 */
export function deliveryLine(
  sale: Parameters<typeof deliveryOf>[0],
  sample: Parameters<typeof deliveryOf>[1],
  mode: MarginMode | undefined,
  settings?: Parameters<typeof deliveryOf>[2],
): { entered: number; ttc: number; margin: number } {
  const part = deliveryOf(sale, sample, settings);
  return { entered: part.entered, ttc: part.ttc, margin: pickMargin(deliveryMargins(part), mode) };
}

export function buildStats(
  products: Product[],
  rows: ProductRow[],
  movements: Movement[],
  sales: Sale[] = [],
  /** Marge mise en avant. Absent = calcul historique (prix tel que saisi). */
  marginMode?: MarginMode,
  /** Regime de TVA de la boutique, pour lire la marge des lignes a TVA normale. */
  vatSettings?: SchemeSettings,
): InventoryStats {
  const months: MonthPoint[] = [];
  const now = new Date();
  for (let i = 11; i >= 0; i -= 1) {
    const cursor = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = monthKey(cursor.toISOString());
    months.push({
      key,
      label: formatMonth(cursor.toISOString()),
      revenue: 0,
      cost: 0,
      margin: 0,
      salesCount: 0,
    });
  }
  const byKey = new Map(months.map((item) => [item.key, item]));
  const productsById = new Map(products.map((item) => [item.id, item]));

  let totalRevenue = 0;
  let monthRevenue = 0;
  let yearRevenue = 0;
  let monthSales = 0;
  let monthMargins = EMPTY_MARGINS;
  let yearMargins = EMPTY_MARGINS;
  let totalMargins = EMPTY_MARGINS;

  const add = (date: string, revenue: number, cost: number, margins: MarginSet, countsAsSale: boolean) => {
    const margin = pickMargin(margins, marginMode);
    totalRevenue += revenue;
    totalMargins = addMargins(totalMargins, margins);
    if (isSameYear(date)) {
      yearRevenue += revenue;
      yearMargins = addMargins(yearMargins, margins);
    }
    if (isSameMonth(date)) {
      monthRevenue += revenue;
      monthMargins = addMargins(monthMargins, margins);
      if (countsAsSale) monthSales += 1;
    }
    const bucket = byKey.get(monthKey(date));
    if (bucket) {
      bucket.revenue += revenue;
      bucket.cost += cost;
      bucket.margin += margin;
      if (countsAsSale) bucket.salesCount += 1;
    }
  };

  const firstLineOfSale = new Map<string, Movement>();
  for (const move of movements) {
    // Remember the first active sale line even when commission is 0 €, so HT delivery keeps pricesAreTtc.
    if (!move.voidedAt && move.type === "sortie" && move.reason === "vente" && move.saleId && !firstLineOfSale.has(move.saleId)) {
      firstLineOfSale.set(move.saleId, move);
    }
    const revenue = saleRevenue(move);
    if (!revenue) continue;
    const cost = saleCost(move, productsById);
    add(move.date, revenue, cost, saleMargins(move, cost, vatSettings), true);
  }

  for (const sale of sales) {
    if (sale.status === "voided" || !sale.deliveryFeeCents) continue;
    const delivery = deliveryOf(sale, firstLineOfSale.get(sale.id), vatSettings);
    add(sale.date, sale.deliveryFeeCents / 100, 0, deliveryMargins(delivery), false);
  }

  return {
    productCount: rows.length,
    alertCount: rows.filter((row) => row.isAlert).length,
    outCount: rows.filter((row) => row.isOut).length,
    reservedCount: rows.filter((row) => row.status === "reserve").length,
    restorationCount: rows.filter((row) => row.status === "restauration").length,
    piecesInStock: rows.reduce((sum, row) => sum + Math.max(row.available, 0), 0),
    stockValue: rows.reduce((sum, row) => sum + Math.max(row.stockValue, 0), 0),
    saleValue: rows.reduce((sum, row) => sum + Math.max(row.saleValue, 0), 0),
    potentialMargin: rows.reduce((sum, row) => sum + (row.available > 0 ? row.potentialMargin : 0), 0),
    monthRevenue,
    yearRevenue,
    totalRevenue,
    monthMargin: pickMargin(monthMargins, marginMode),
    yearMargin: pickMargin(yearMargins, marginMode),
    totalMargin: pickMargin(totalMargins, marginMode),
    margins: { month: monthMargins, year: yearMargins, total: totalMargins },
    monthSales,
    months,
  };
}

export function movementsOf(productId: string, movements: Movement[]): Movement[] {
  return movements
    .filter((move) => move.productId === productId)
    .sort((a, b) => b.date.localeCompare(a.date));
}
