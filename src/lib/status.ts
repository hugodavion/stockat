import { db } from "@/lib/db";
import { bumpLanRefresh, isLanClient, lanRpc } from "@/lib/lanClient";
import { nowIso } from "@/lib/format";
import { stockOf } from "@/lib/stock";
import type { ProductStatus } from "@/lib/types";

export const STATUSES: ProductStatus[] = ["en_stock", "reserve", "restauration", "vendu"];

export const STATUS_LABEL: Record<ProductStatus, string> = {
  en_stock: "En stock",
  reserve: "Réservé",
  restauration: "En restauration",
  vendu: "Vendu",
};

export function asStatus(value: unknown): ProductStatus {
  return STATUSES.includes(value as ProductStatus) ? (value as ProductStatus) : "en_stock";
}

export function nextStatus(current: ProductStatus, available: number): ProductStatus {
  if (available <= 0) return "vendu";
  if (current === "vendu") return "en_stock";
  return current;
}

export async function syncProductStatus(productId: string) {
  if (isLanClient()) {
    await lanRpc("syncProductStatus", { productId });
    bumpLanRefresh();
    return;
  }
  const product = await db.products.get(productId);
  if (!product) return;
  const movements = await db.movements.where("productId").equals(productId).toArray();
  const available = stockOf(product, movements).available;
  const status = nextStatus(asStatus(product.status), available);
  if (status !== asStatus(product.status)) {
    await db.products.update(productId, { status, updatedAt: nowIso() });
  }
}
