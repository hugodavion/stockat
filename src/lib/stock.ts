import type {
  InventoryStats,
  MonthPoint,
  Movement,
  Product,
  ProductRow,
  Reservation,
  RestorationCost,
  Sale,
} from "@/lib/types";
import { formatMonth, isSameMonth, isSameYear, monthKey } from "@/lib/format";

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

export function buildRows(
  products: Product[],
  movements: Movement[],
  includeArchived = false,
  reservations: Reservation[] = [],
  restorationCosts: RestorationCost[] = [],
): ProductRow[] {
  return products
    .filter((product) => includeArchived || product.archived === 0)
    .map((product) => {
      const { entries, exits, available } = stockOf(product, movements);
      const reservedQuantity = reservations
        .filter((item) => item.productId === product.id && item.status === "active" && item.expiresAt > new Date().toISOString())
        .reduce((sum, item) => sum + item.quantity, 0);
      const restorationCost = restorationCosts
        .filter((item) => item.productId === product.id && !item.voidedAt)
        .reduce((sum, item) => sum + item.amountCents / 100, 0);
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
        potentialMargin: (product.salePrice - product.purchasePrice) * available,
        restorationCost,
        reservedQuantity,
        sellable: Math.max(0, available - reservedQuantity),
      };
    })
    .sort((a, b) => a.reference.localeCompare(b.reference, "fr"));
}

function saleCost(move: Movement, products: Product[]): number {
  if (move.voidedAt || move.type !== "sortie" || move.reason !== "vente") return 0;
  if (Number.isSafeInteger(move.unitCostCents)) return ((move.unitCostCents ?? 0) * move.quantity) / 100;
  if (Number.isFinite(move.unitCost)) return (move.unitCost ?? 0) * move.quantity;
  const product = products.find((item) => item.id === move.productId);
  return (product?.purchasePrice ?? 0) * move.quantity;
}

function saleRevenue(move: Movement): number {
  if (move.voidedAt || move.type !== "sortie" || move.reason !== "vente") return 0;
  return Number.isSafeInteger(move.unitPriceCents)
    ? ((move.unitPriceCents ?? 0) * move.quantity) / 100
    : move.unitPrice * move.quantity;
}

export function buildStats(
  products: Product[],
  rows: ProductRow[],
  movements: Movement[],
  sales: Sale[] = [],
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

  let totalRevenue = 0;
  let totalMargin = 0;
  let monthRevenue = 0;
  let yearRevenue = 0;
  let monthMargin = 0;
  let yearMargin = 0;
  let monthSales = 0;

  for (const move of movements) {
    const revenue = saleRevenue(move);
    if (!revenue) continue;
    const cost = saleCost(move, products);
    const margin = revenue - cost;
    totalRevenue += revenue;
    totalMargin += margin;
    if (isSameYear(move.date)) {
      yearRevenue += revenue;
      yearMargin += margin;
    }
    if (isSameMonth(move.date)) {
      monthRevenue += revenue;
      monthMargin += margin;
      monthSales += 1;
    }
    const bucket = byKey.get(monthKey(move.date));
    if (bucket) {
      bucket.revenue += revenue;
      bucket.cost += cost;
      bucket.margin += margin;
      bucket.salesCount += 1;
    }
  }

  for (const sale of sales) {
    if (sale.status === "voided" || !sale.deliveryFeeCents) continue;
    const revenue = sale.deliveryFeeCents / 100;
    totalRevenue += revenue;
    totalMargin += revenue;
    if (isSameYear(sale.date)) {
      yearRevenue += revenue;
      yearMargin += revenue;
    }
    if (isSameMonth(sale.date)) {
      monthRevenue += revenue;
      monthMargin += revenue;
    }
    const bucket = byKey.get(monthKey(sale.date));
    if (bucket) {
      bucket.revenue += revenue;
      bucket.margin += revenue;
    }
  }

  return {
    productCount: rows.length,
    alertCount: rows.filter((row) => row.isAlert).length,
    outCount: rows.filter((row) => row.isOut).length,
    reservedCount: rows.filter((row) => row.status === "reserve").length,
    restorationCount: rows.filter((row) => row.status === "restauration").length,
    piecesInStock: rows.reduce((sum, row) => sum + Math.max(row.available, 0), 0),
    stockValue: rows.reduce((sum, row) => sum + Math.max(row.stockValue, 0), 0),
    monthRevenue,
    yearRevenue,
    totalRevenue,
    monthMargin,
    yearMargin,
    totalMargin,
    monthSales,
    months,
  };
}

export function movementsOf(productId: string, movements: Movement[]): Movement[] {
  return movements
    .filter((move) => move.productId === productId)
    .sort((a, b) => b.date.localeCompare(a.date));
}
