import { bumpInventory, db } from "@/lib/db";
import { bumpLanRefresh, isLanClient, lanRpc } from "@/lib/lanClient";
import { newId, nowIso } from "@/lib/format";
import { settingsSnapshot } from "@/lib/movements";
import { syncProductStatus } from "@/lib/status";
import { stockOf } from "@/lib/stock";
import type { InventoryCount, InventorySession, Movement } from "@/lib/types";

export async function startInventorySession(input: {
  label: string;
  locationFilter?: string;
  productIds: string[];
  note?: string;
}) {
  if (isLanClient()) {
    const id = await lanRpc<string>("startInventorySession", input);
    bumpLanRefresh();
    return id;
  }
  if (!input.productIds.length) throw new Error("Aucun article à inventorier.");
  const id = newId();
  const stamp = nowIso();
  await db.transaction("rw", db.products, db.movements, db.inventorySessions, db.inventoryCounts, async () => {
    const products = await db.products.bulkGet(input.productIds);
    const movements = await db.movements.toArray();
    const session: InventorySession = {
      id,
      label: input.label.trim() || `Inventaire ${new Date().toLocaleDateString("fr-FR")}`,
      locationFilter: input.locationFilter?.trim() ?? "",
      status: "draft",
      startedAt: stamp,
      note: input.note?.trim() ?? "",
      createdAt: stamp,
      updatedAt: stamp,
    };
    await db.inventorySessions.add(session);
    const counts: InventoryCount[] = products.filter(Boolean).map((product) => ({
      id: newId(),
      sessionId: id,
      productId: product!.id,
      expectedQuantity: stockOf(product!, movements).available,
      note: "",
      createdAt: stamp,
      updatedAt: stamp,
    }));
    await db.inventoryCounts.bulkAdd(counts);
  });
  bumpInventory();
  return id;
}

export async function recordInventoryCount(sessionId: string, productId: string, counted: number, note = "") {
  if (isLanClient()) {
    await lanRpc("recordInventoryCount", { sessionId, productId, counted, note });
    bumpLanRefresh();
    return;
  }
  if (!Number.isSafeInteger(counted) || counted < 0) throw new Error("Le comptage doit être un entier positif ou nul.");
  const row = await db.inventoryCounts.where("[sessionId+productId]").equals([sessionId, productId]).first();
  if (!row) throw new Error("Ligne d’inventaire introuvable.");
  await db.inventoryCounts.update(row.id, {
    countedQuantity: counted,
    countedAt: nowIso(),
    note: note.trim(),
    updatedAt: nowIso(),
  });
  bumpInventory();
}

export async function completeInventorySession(sessionId: string) {
  if (isLanClient()) {
    await lanRpc("completeInventorySession", { sessionId });
    bumpLanRefresh();
    return;
  }
  await db.transaction("rw", [db.inventorySessions, db.inventoryCounts, db.movements, db.products, db.settings], async () => {
    const session = await db.inventorySessions.get(sessionId);
    if (!session || session.status !== "draft") throw new Error("Session d’inventaire introuvable.");
    const counts = await db.inventoryCounts.where("sessionId").equals(sessionId).toArray();
    if (counts.some((item) => item.countedQuantity == null)) throw new Error("Toutes les lignes doivent être comptées.");
    const settings = await db.settings.get("main");
    const snapshot = settingsSnapshot(settings);
    const stamp = nowIso();
    for (const count of counts) {
      const product = await db.products.get(count.productId);
      if (!product) continue;
      // Compute the adjustment against current live stock so sales or entries
      // recorded while the session was in draft cannot push stock negative.
      const productMoves = await db.movements.where("productId").equals(count.productId).toArray();
      const liveExpected = stockOf(product, productMoves).available;
      const delta = count.countedQuantity! - liveExpected;
      if (delta === 0) continue;
      const movement: Movement = {
        id: newId(),
        inventorySessionId: sessionId,
        productId: count.productId,
        type: delta > 0 ? "entree" : "sortie",
        reason: "inventaire",
        quantity: Math.abs(delta),
        unitPrice: 0,
        unitPriceCents: 0,
        unitCost: 0,
        unitCostCents: 0,
        date: stamp,
        party: "",
        note: `Inventaire : ${session.label}${count.note ? `, ${count.note}` : ""}`,
        ...snapshot,
        createdAt: stamp,
        updatedAt: stamp,
        migrationQuality: "exact",
      };
      await db.movements.add(movement);
      await db.inventoryCounts.update(count.id, {
        expectedQuantity: liveExpected,
        movementId: movement.id,
        updatedAt: stamp,
      });
      await syncProductStatus(count.productId);
    }
    await db.inventorySessions.update(sessionId, {
      status: "completed",
      completedAt: stamp,
      updatedAt: stamp,
    });
  });
  bumpInventory();
}

export async function cancelInventorySession(sessionId: string) {
  if (isLanClient()) {
    await lanRpc("cancelInventorySession", { sessionId });
    bumpLanRefresh();
    return;
  }
  const session = await db.inventorySessions.get(sessionId);
  if (!session || session.status !== "draft") return;
  await db.inventorySessions.update(sessionId, {
    status: "cancelled",
    updatedAt: nowIso(),
  });
  bumpInventory();
}

/**
 * Records all counts and completes the inventory session inside a single atomic transaction.
 * Avoids N+1 RPC round trips and partial draft updates over LAN.
 */
export async function completeInventoryWithCounts(
  sessionId: string,
  entries: { productId: string; counted: number; note?: string }[],
): Promise<void> {
  if (isLanClient()) {
    await lanRpc("completeInventoryWithCounts", { sessionId, entries });
    bumpLanRefresh();
    return;
  }
  for (const entry of entries) {
    if (!Number.isSafeInteger(entry.counted) || entry.counted < 0) {
      throw new Error("Le comptage doit être un entier positif ou nul.");
    }
  }
  await db.transaction("rw", [db.inventorySessions, db.inventoryCounts, db.movements, db.products, db.settings], async () => {
    const session = await db.inventorySessions.get(sessionId);
    if (!session || session.status !== "draft") throw new Error("Session d’inventaire introuvable.");
    const counts = await db.inventoryCounts.where("sessionId").equals(sessionId).toArray();
    const byProduct = new Map(entries.map((entry) => [entry.productId, entry]));
    const stamp = nowIso();
    for (const count of counts) {
      const provided = byProduct.get(count.productId);
      if (provided) {
        count.countedQuantity = provided.counted;
        count.note = provided.note?.trim() ?? count.note;
        await db.inventoryCounts.update(count.id, {
          countedQuantity: provided.counted,
          countedAt: stamp,
          note: count.note,
          updatedAt: stamp,
        });
      }
      if (count.countedQuantity == null) throw new Error("Toutes les lignes doivent être comptées.");
    }
    const settings = await db.settings.get("main");
    const snapshot = settingsSnapshot(settings);
    for (const count of counts) {
      const product = await db.products.get(count.productId);
      if (!product) continue;
      const productMoves = await db.movements.where("productId").equals(count.productId).toArray();
      const liveExpected = stockOf(product, productMoves).available;
      const delta = count.countedQuantity! - liveExpected;
      if (delta === 0) continue;
      const movement: Movement = {
        id: newId(),
        inventorySessionId: sessionId,
        productId: count.productId,
        type: delta > 0 ? "entree" : "sortie",
        reason: "inventaire",
        quantity: Math.abs(delta),
        unitPrice: 0,
        unitPriceCents: 0,
        unitCost: 0,
        unitCostCents: 0,
        date: stamp,
        party: "",
        note: `Inventaire : ${session.label}${count.note ? `, ${count.note}` : ""}`,
        ...snapshot,
        createdAt: stamp,
        updatedAt: stamp,
        migrationQuality: "exact",
      };
      await db.movements.add(movement);
      await db.inventoryCounts.update(count.id, {
        expectedQuantity: liveExpected,
        movementId: movement.id,
        updatedAt: stamp,
      });
      await syncProductStatus(count.productId);
    }
    await db.inventorySessions.update(sessionId, {
      status: "completed",
      completedAt: stamp,
      updatedAt: stamp,
    });
  });
  bumpInventory();
}
