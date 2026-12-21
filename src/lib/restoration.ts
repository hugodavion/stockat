import { bumpInventory, db } from "@/lib/db";
import { bumpLanRefresh, isLanClient, lanRpc } from "@/lib/lanClient";
import { newId, nowIso } from "@/lib/format";
import { stockOf } from "@/lib/stock";
import type { RestorationCost } from "@/lib/types";

export async function addRestorationCost(input: {
  productId: string;
  kind: RestorationCost["kind"];
  date: string;
  description: string;
  amount: number;
}) {
  if (isLanClient()) {
    const id = await lanRpc<string>("addRestorationCost", input);
    bumpLanRefresh();
    return id;
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0) throw new Error("Le coût doit être supérieur à zéro.");
  const stamp = nowIso();
  const cost: RestorationCost = {
    id: newId(),
    productId: input.productId,
    kind: input.kind,
    date: new Date(input.date).toISOString(),
    description: input.description.trim(),
    amountCents: Math.round(input.amount * 100),
    createdAt: stamp,
    updatedAt: stamp,
  };
  await db.transaction("rw", db.products, db.restorationCosts, async () => {
    if (!(await db.products.get(input.productId))) throw new Error("Article introuvable.");
    await db.restorationCosts.add(cost);
    await db.products.update(input.productId, { status: "restauration", updatedAt: stamp });
  });
  bumpInventory();
  return cost.id;
}

export async function voidRestorationCost(id: string) {
  if (isLanClient()) {
    await lanRpc("voidRestorationCost", { id });
    bumpLanRefresh();
    return;
  }
  await db.transaction("rw", db.restorationCosts, db.products, db.movements, async () => {
    const cost = await db.restorationCosts.get(id);
    if (!cost || cost.voidedAt) return;
    const stamp = nowIso();
    await db.restorationCosts.update(id, { voidedAt: stamp, updatedAt: stamp });
    const remaining = await db.restorationCosts
      .where("productId")
      .equals(cost.productId)
      .filter((item) => item.id !== id && !item.voidedAt)
      .count();
    const product = await db.products.get(cost.productId);
    if (product && remaining === 0 && product.status === "restauration") {
      const movements = await db.movements.where("productId").equals(product.id).toArray();
      await db.products.update(product.id, {
        status: stockOf(product, movements).available <= 0 ? "vendu" : "en_stock",
        updatedAt: stamp,
      });
    }
  });
  bumpInventory();
}
