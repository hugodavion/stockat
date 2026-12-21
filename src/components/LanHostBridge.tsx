"use client";

import { useEffect } from "react";
import { exportBackup } from "@/lib/backup";
import { removeCategory, renameCategory } from "@/lib/categoriesStore";
import { db, ensureSettings, inventoryBus, saveSettings } from "@/lib/db";
import { cancelPayout, recordPayout, returnToDepositor, saveDeposit } from "@/lib/deposits";
import { importArticles } from "@/lib/importExcel";
import {
  cancelInventorySession,
  completeInventorySession,
  completeInventoryWithCounts,
  recordInventoryCount,
  startInventorySession,
} from "@/lib/inventorySessions";
import { saveLotPurchase } from "@/lib/lotPurchase";
import { isMaintenanceLocked } from "@/lib/maintenanceLock";
import { saveMovement, voidMovement } from "@/lib/movements";
import { deleteParty, markWishNotified, saveParty, upsertParty } from "@/lib/parties";
import { saveProductFormLan, setProductArchived } from "@/lib/productSave";
import { cancelReservation, expireReservations, saveReservation } from "@/lib/reservations";
import { addRestorationCost, voidRestorationCost } from "@/lib/restoration";
import { saveSale, voidSale } from "@/lib/sales";
import { syncProductStatus } from "@/lib/status";
import { publishAllSellableProducts, setProductsWebPublished } from "@/lib/webSync";
import { useWebSync } from "@/components/WebSyncProvider";
import type { LanRpcMethod, LanStateSnapshot } from "@/lib/lanClient";

let stateVersion = 1;
let closingLocked = false;
let fifoTail: Promise<unknown> = Promise.resolve();
let activeRpcCount = 0;

/** Waits up to `timeoutMs` for any in-flight LAN mutation to finish before closing backup runs. */
export function drainLanRpc(timeoutMs = 5_000): Promise<void> {
  if (activeRpcCount === 0) return Promise.resolve();
  return new Promise((resolve) => {
    const start = Date.now();
    const timer = window.setInterval(() => {
      if (activeRpcCount === 0 || Date.now() - start >= timeoutMs) {
        window.clearInterval(timer);
        resolve();
      }
    }, 50);
  });
}

function enqueueDexie<T>(fn: () => Promise<T>): Promise<T> {
  activeRpcCount += 1;
  const task = fifoTail.then(fn, fn);
  fifoTail = task.then(
    () => undefined,
    () => undefined,
  );
  return task.finally(() => {
    activeRpcCount = Math.max(0, activeRpcCount - 1);
  });
}

function rpcError(message: string, status = 400): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

type WebSyncHooks = {
  config: LanStateSnapshot["webSync"]["config"];
  syncing: boolean;
  syncNow: () => Promise<unknown>;
  retryConflict: (id: string) => Promise<unknown>;
  dismissConflict: (id: string, reason: string) => Promise<void>;
  resumeAfterRestore: () => Promise<void>;
};

let latestWebSync: WebSyncHooks = {
  config: null,
  syncing: false,
  syncNow: async () => null,
  retryConflict: async () => null,
  dismissConflict: async () => undefined,
  resumeAfterRestore: async () => undefined,
};

async function readLanSnapshot(): Promise<LanStateSnapshot> {
  const [
    settings,
    products,
    movements,
    parties,
    sales,
    reservations,
    restorationCosts,
    inventorySessions,
    inventoryCounts,
    closures,
    webOrders,
  ] = await Promise.all([
    ensureSettings(),
    db.products.toArray(),
    db.movements.toArray(),
    db.parties.toArray(),
    db.sales.toArray(),
    db.reservations.toArray(),
    db.restorationCosts.toArray(),
    db.inventorySessions.toArray(),
    db.inventoryCounts.toArray(),
    db.closures.toArray(),
    db.webOrders.toArray(),
  ]);
  return {
    version: stateVersion,
    settings,
    products,
    movements,
    parties,
    sales,
    reservations,
    restorationCosts,
    inventorySessions,
    inventoryCounts,
    closures,
    webOrders,
    webSync: {
      config: latestWebSync.config,
      syncing: latestWebSync.syncing,
    },
  };
}

/** Closed whitelist dispatcher for LAN RPC calls executed on the PC host. */
export async function executeLanRpc(method: string, args: unknown): Promise<unknown> {
  if (closingLocked) {
    throw rpcError("Stockat est en cours de fermeture sur l’ordinateur. Réessayez dans un instant.", 503);
  }
  const locked = isMaintenanceLocked();
  if (locked) {
    throw rpcError(`Opération en cours sur l’ordinateur (${locked}). Réessayez dans un instant.`, 503);
  }

  // Dedicated async lane for Web Sync so HTTPS calls never block in-store Dexie sales.
  if (method === "webSyncNow") {
    void latestWebSync.syncNow();
    return { started: true };
  }
  if (method === "webSyncRetryConflict") {
    const { externalOrderId } = (args ?? {}) as { externalOrderId: string };
    return enqueueDexie(() => latestWebSync.retryConflict(String(externalOrderId)));
  }
  if (method === "webSyncDismissConflict") {
    const { externalOrderId, reason } = (args ?? {}) as { externalOrderId: string; reason: string };
    return enqueueDexie(() => latestWebSync.dismissConflict(String(externalOrderId), String(reason ?? "")));
  }
  if (method === "webSyncResumeAfterRestore") {
    return enqueueDexie(() => latestWebSync.resumeAfterRestore());
  }

  const handlers: Record<Exclude<LanRpcMethod, "webSyncNow" | "webSyncRetryConflict" | "webSyncDismissConflict" | "webSyncResumeAfterRestore">, (payload: unknown) => Promise<unknown>> = {
    saveSettings: (p) => saveSettings(p as Parameters<typeof saveSettings>[0]),
    renameCategory: (p) => {
      const { from, to } = p as { from: string; to: string };
      return renameCategory(from, to);
    },
    removeCategory: (p) => {
      const { name } = p as { name: string };
      return removeCategory(name);
    },
    saveProductFormLan: (p) => saveProductFormLan(p as Parameters<typeof saveProductFormLan>[0]),
    setProductArchived: (p) => {
      const { productId, archived } = p as { productId: string; archived: boolean };
      return setProductArchived(productId, archived);
    },
    syncProductStatus: (p) => {
      const { productId } = p as { productId: string };
      return syncProductStatus(productId);
    },
    importArticles: (p) => importArticles(p as Parameters<typeof importArticles>[0]),
    saveMovement: (p) => saveMovement(p as Parameters<typeof saveMovement>[0]),
    voidMovement: (p) => {
      const { id } = p as { id: string };
      return voidMovement(id);
    },
    saveLotPurchase: (p) => saveLotPurchase(p as Parameters<typeof saveLotPurchase>[0]),
    saveSale: (p) => saveSale(p as Parameters<typeof saveSale>[0]),
    voidSale: (p) => {
      const { id } = p as { id: string };
      return voidSale(id);
    },
    saveReservation: (p) => saveReservation(p as Parameters<typeof saveReservation>[0]),
    cancelReservation: (p) => {
      const { id } = p as { id: string };
      return cancelReservation(id);
    },
    expireReservations: () => expireReservations(),
    saveDeposit: (p) => saveDeposit(p as Parameters<typeof saveDeposit>[0]),
    recordPayout: (p) => {
      const { productId, cents, method } = p as { productId: string; cents: number; method?: Parameters<typeof recordPayout>[2] };
      // Always use PC wall clock rather than untrusted JSON timestamps.
      return recordPayout(productId, cents, method, new Date());
    },
    cancelPayout: (p) => {
      const { productId } = p as { productId: string };
      return cancelPayout(productId);
    },
    returnToDepositor: (p) => {
      const { productId } = p as { productId: string };
      return returnToDepositor(productId, new Date());
    },
    addRestorationCost: (p) => addRestorationCost(p as Parameters<typeof addRestorationCost>[0]),
    voidRestorationCost: (p) => {
      const { id } = p as { id: string };
      return voidRestorationCost(id);
    },
    startInventorySession: (p) => startInventorySession(p as Parameters<typeof startInventorySession>[0]),
    recordInventoryCount: (p) => {
      const { sessionId, productId, counted, note } = p as { sessionId: string; productId: string; counted: number; note?: string };
      return recordInventoryCount(sessionId, productId, counted, note);
    },
    completeInventorySession: (p) => {
      const { sessionId } = p as { sessionId: string };
      return completeInventorySession(sessionId);
    },
    completeInventoryWithCounts: (p) => {
      const { sessionId, entries } = p as { sessionId: string; entries: Parameters<typeof completeInventoryWithCounts>[1] };
      return completeInventoryWithCounts(sessionId, entries);
    },
    cancelInventorySession: (p) => {
      const { sessionId } = p as { sessionId: string };
      return cancelInventorySession(sessionId);
    },
    upsertParty: (p) => {
      const { kind, name } = p as { kind: Parameters<typeof upsertParty>[0]; name: string };
      return upsertParty(kind, name);
    },
    saveParty: (p) => saveParty(p as Parameters<typeof saveParty>[0]),
    deleteParty: (p) => {
      const { partyId } = p as { partyId: string };
      return deleteParty(partyId);
    },
    markWishNotified: (p) => {
      const { partyId, productId } = p as { partyId: string; productId: string };
      return markWishNotified(partyId, productId);
    },
    setProductsWebPublished: (p) => {
      const { ids, published } = p as { ids: string[]; published: boolean };
      return setProductsWebPublished(ids, published);
    },
    publishAllSellableProducts: () => publishAllSellableProducts(),
  };

  const handler = Object.prototype.hasOwnProperty.call(handlers, method)
    ? handlers[method as keyof typeof handlers]
    : undefined;
  if (!handler) {
    throw rpcError(`Action non autorisée : ${method}`, 403);
  }
  return enqueueDexie(() => handler(args));
}

/**
 * Mounted on the PC Electron renderer (above `<Onboarding />`) to serve state,
 * photos, backup exports, and whitelisted RPCs to paired phones and tablets.
 */
export function LanHostBridge() {
  const webSync = useWebSync();

  useEffect(() => {
    latestWebSync = {
      config: webSync.config,
      syncing: webSync.syncing,
      syncNow: webSync.syncNow,
      retryConflict: webSync.retryConflict,
      dismissConflict: webSync.dismissConflict,
      resumeAfterRestore: webSync.resumeAfterRestore,
    };
    window.stockat?.lanNotifyChange?.().catch(() => undefined);
  }, [webSync.config, webSync.syncing, webSync.syncNow, webSync.retryConflict, webSync.dismissConflict, webSync.resumeAfterRestore]);

  useEffect(() => {
    if (typeof window === "undefined" || !window.stockat?.onLanRequest) return;
    let notifyTimer: number | null = null;
    const scheduleNotify = () => {
      stateVersion += 1;
      if (notifyTimer != null) window.clearTimeout(notifyTimer);
      notifyTimer = window.setTimeout(() => {
        notifyTimer = null;
        void window.stockat?.lanNotifyChange?.().catch(() => undefined);
      }, 150);
    };
    const onBeforeClose = () => {
      closingLocked = true;
    };
    const onCloseCancelled = () => {
      closingLocked = false;
    };

    const offRequest = window.stockat.onLanRequest(async (message) => {
      if (message.channel === "state") return readLanSnapshot();
      if (message.channel === "photo") {
        const { photoId } = (message.payload ?? {}) as { photoId?: string };
        if (!photoId) return null;
        const photo = await db.photos.get(photoId);
        return photo?.dataUrl ?? null;
      }
      if (message.channel === "backup") return exportBackup({ photos: true });
      if (message.channel === "rpc") {
        const { method, args } = (message.payload ?? {}) as { method?: string; args?: unknown };
        if (!method) throw rpcError("Méthode RPC manquante.", 400);
        return executeLanRpc(method, args);
      }
      throw rpcError("Canal LAN inconnu.", 400);
    });

    inventoryBus.addEventListener("change", scheduleNotify);
    window.addEventListener("stockat:before-close", onBeforeClose);
    window.addEventListener("stockat:close-cancelled", onCloseCancelled);
    return () => {
      if (notifyTimer != null) window.clearTimeout(notifyTimer);
      offRequest();
      inventoryBus.removeEventListener("change", scheduleNotify);
      window.removeEventListener("stockat:before-close", onBeforeClose);
      window.removeEventListener("stockat:close-cancelled", onCloseCancelled);
    };
  }, []);

  return null;
}
