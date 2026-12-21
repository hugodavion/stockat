"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useInventory } from "@/hooks/useInventory";
import { inventoryBus } from "@/lib/db";
import type { WebSyncConfig } from "@/lib/desktop";
import { bumpLanRefresh, isLanClient, lanRpc } from "@/lib/lanClient";
import {
  dismissWebOrder,
  listWebOrderConflicts,
  retryWebOrder,
  runWebSyncCycle,
  type ImportWebOrderResult,
  type WebSyncCycleResult,
  type WebSyncTransport,
} from "@/lib/webSync";
import type { WebOrder } from "@/lib/types";

type WebSyncContextValue = {
  config: WebSyncConfig | null;
  syncing: boolean;
  conflicts: WebOrder[];
  lastResult: WebSyncCycleResult | null;
  refreshConfig: () => Promise<void>;
  syncNow: () => Promise<WebSyncCycleResult | null>;
  retryConflict: (externalOrderId: string) => Promise<ImportWebOrderResult | null>;
  dismissConflict: (externalOrderId: string, reason: string) => Promise<void>;
  resumeAfterRestore: () => Promise<void>;
};

const WebSyncContext = createContext<WebSyncContextValue>({
  config: null,
  syncing: false,
  conflicts: [],
  lastResult: null,
  refreshConfig: async () => undefined,
  syncNow: async () => null,
  retryConflict: async () => null,
  dismissConflict: async () => undefined,
  resumeAfterRestore: async () => undefined,
});

function createIpcTransport(): WebSyncTransport | null {
  const invoke = window.stockat?.webSyncRequest;
  if (!invoke) return null;
  return {
    status: async () => {
      const res = await invoke({ action: "status" });
      if (!res.ok) throw new Error(res.error || "Impossible de contacter le site.");
      const data = (res.data ?? {}) as Record<string, unknown>;
      return {
        ok: data.ok !== false,
        protocolVersion: typeof data.protocolVersion === "number" ? data.protocolVersion : undefined,
        siteName: typeof data.siteName === "string" ? data.siteName : undefined,
        knownPhotoIds: Array.isArray(data.knownPhotoIds)
          ? data.knownPhotoIds.filter((id): id is string => typeof id === "string")
          : [],
      };
    },
    fetchOrders: async () => {
      const res = await invoke({ action: "fetchOrders" });
      if (!res.ok) throw new Error(res.error || "Impossible de récupérer les commandes web.");
      const data = (res.data ?? {}) as Record<string, unknown>;
      return { orders: Array.isArray(data.orders) ? data.orders : [] };
    },
    uploadPhoto: async ({ photoId, productId, dataUrl }) => {
      const res = await invoke({ action: "uploadPhoto", photoId, productId, dataUrl });
      if (!res.ok) throw new Error(res.error || `Échec d’envoi de la photo ${photoId}.`);
    },
    pushCatalog: async (catalog) => {
      const res = await invoke({ action: "pushCatalog", catalog });
      if (!res.ok) throw new Error(res.error || "Échec de publication du catalogue.");
      const data = (res.data ?? {}) as Record<string, unknown>;
      return {
        ok: data.ok !== false,
        syncedCount: typeof data.syncedCount === "number" ? data.syncedCount : undefined,
      };
    },
    ackOrder: async (externalOrderId, body) => {
      const res = await invoke({ action: "ackOrder", externalOrderId, body });
      if (!res.ok) throw new Error(res.error || `Échec de confirmation de la commande ${externalOrderId}.`);
    },
  };
}

export function WebSyncProvider({ children }: { children: ReactNode }) {
  const { webOrders, webSyncState } = useInventory();
  const [localConfig, setLocalConfig] = useState<WebSyncConfig | null>(null);
  const [localSyncing, setLocalSyncing] = useState(false);
  const [localConflicts, setLocalConflicts] = useState<WebOrder[]>([]);
  const [lastResult, setLastResult] = useState<WebSyncCycleResult | null>(null);
  const closingRef = useRef(false);
  const syncActiveRef = useRef(false);
  const suppressAutoUntilRef = useRef(0);
  const lastAutoSyncRef = useRef(0);
  const lanMode = isLanClient();

  const lanConflicts = useMemo(
    () =>
      webOrders
        .filter((row) => row.status === "conflict")
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [webOrders],
  );

  const config = lanMode ? webSyncState?.config ?? null : localConfig;
  const syncing = lanMode ? Boolean(webSyncState?.syncing) : localSyncing;
  const conflicts = lanMode ? lanConflicts : localConflicts;

  const refreshConflicts = useCallback(async () => {
    if (isLanClient()) return;
    try {
      setLocalConflicts(await listWebOrderConflicts());
    } catch {
      // IndexedDB not ready yet.
    }
  }, []);

  const refreshConfig = useCallback(async () => {
    if (isLanClient()) {
      bumpLanRefresh();
      return;
    }
    const getter = window.stockat?.webSyncGetConfig;
    if (!getter) {
      setLocalConfig(null);
      return;
    }
    try {
      setLocalConfig(await getter());
    } catch {
      setLocalConfig(null);
    }
  }, []);

  const syncNow = useCallback(async (): Promise<WebSyncCycleResult | null> => {
    if (isLanClient()) {
      await lanRpc("webSyncNow");
      bumpLanRefresh();
      return null;
    }
    if (closingRef.current) return null;
    const transport = createIpcTransport();
    if (!transport) return null;
    syncActiveRef.current = true;
    setLocalSyncing(true);
    try {
      const result = await runWebSyncCycle(transport);
      if (!result.skipped) {
        setLastResult(result);
        const saved = await window.stockat?.webSyncSaveStatus?.({
          lastSyncAt: result.syncedAt,
          lastSyncError: "",
        });
        if (saved) setLocalConfig(saved);
      }
      await refreshConflicts();
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Erreur de synchronisation.";
      const saved = await window.stockat?.webSyncSaveStatus?.({ lastSyncError: message });
      if (saved) setLocalConfig(saved);
      await refreshConflicts();
      return null;
    } finally {
      syncActiveRef.current = false;
      // Ignore inventoryBus notifications emitted by the sync cycle itself.
      suppressAutoUntilRef.current = Date.now() + 1_500;
      setLocalSyncing(false);
    }
  }, [refreshConflicts]);

  const retryConflict = useCallback(
    async (externalOrderId: string) => {
      if (isLanClient()) {
        const res = await lanRpc<ImportWebOrderResult | null>("webSyncRetryConflict", { externalOrderId });
        bumpLanRefresh();
        return res;
      }
      const transport = createIpcTransport();
      if (!transport) return null;
      const result = await retryWebOrder(externalOrderId, transport);
      await refreshConflicts();
      return result;
    },
    [refreshConflicts],
  );

  const dismissConflict = useCallback(
    async (externalOrderId: string, reason: string) => {
      if (isLanClient()) {
        await lanRpc("webSyncDismissConflict", { externalOrderId, reason });
        bumpLanRefresh();
        return;
      }
      const transport = createIpcTransport();
      if (!transport) return;
      await dismissWebOrder(externalOrderId, reason, transport);
      await refreshConflicts();
    },
    [refreshConflicts],
  );

  const resumeAfterRestore = useCallback(async () => {
    if (isLanClient()) {
      await lanRpc("webSyncResumeAfterRestore");
      bumpLanRefresh();
      return;
    }
    const setter = window.stockat?.webSyncSetPausedAfterRestore;
    if (!setter) return;
    setLocalConfig(await setter(false));
    await syncNow();
  }, [syncNow]);

  useEffect(() => {
    if (isLanClient()) return;
    let alive = true;
    const getter = window.stockat?.webSyncGetConfig;
    if (getter) {
      void getter()
        .then((next) => {
          if (alive) setLocalConfig(next);
        })
        .catch(() => {
          if (alive) setLocalConfig(null);
        });
    }
    void listWebOrderConflicts()
      .then((next) => {
        if (alive) setLocalConflicts(next);
      })
      .catch(() => undefined);
    const onInventory = () => {
      void listWebOrderConflicts()
        .then((next) => {
          if (alive) setLocalConflicts(next);
        })
        .catch(() => undefined);
      if (getter) {
        void getter()
          .then((next) => {
            if (alive) setLocalConfig(next);
          })
          .catch(() => undefined);
      }
    };
    const onBeforeClose = () => {
      closingRef.current = true;
    };
    const onCloseCancelled = () => {
      closingRef.current = false;
    };
    inventoryBus.addEventListener("change", onInventory);
    window.addEventListener("stockat:before-close", onBeforeClose);
    window.addEventListener("stockat:close-cancelled", onCloseCancelled);
    return () => {
      alive = false;
      inventoryBus.removeEventListener("change", onInventory);
      window.removeEventListener("stockat:before-close", onBeforeClose);
      window.removeEventListener("stockat:close-cancelled", onCloseCancelled);
    };
  }, []);

  useEffect(() => {
    // Only the PC host runs the periodic auto-sync timer and change-triggered quick sync.
    if (lanMode || !localConfig?.enabled || localConfig.pausedAfterRestore || closingRef.current) return;
    const startupTimer = window.setTimeout(() => {
      void syncNow();
    }, 3_000);
    const minutes = localConfig.autoSyncMinutes;
    const interval =
      minutes > 0
        ? window.setInterval(() => {
            void syncNow();
          }, minutes * 60_000)
        : null;
    let changeTimer: number | null = null;
    const onInventoryChange = () => {
      if (closingRef.current || syncActiveRef.current) return;
      const now = Date.now();
      if (now < suppressAutoUntilRef.current) return;
      if (changeTimer !== null) window.clearTimeout(changeTimer);
      // Debounce rapid local edits/sales so sold online items are removed from the website within seconds.
      const waitMs = Math.max(3_000, lastAutoSyncRef.current + 12_000 - now);
      changeTimer = window.setTimeout(() => {
        changeTimer = null;
        if (closingRef.current || syncActiveRef.current) return;
        lastAutoSyncRef.current = Date.now();
        void syncNow();
      }, waitMs);
    };
    inventoryBus.addEventListener("change", onInventoryChange);
    return () => {
      window.clearTimeout(startupTimer);
      if (interval != null) window.clearInterval(interval);
      if (changeTimer !== null) window.clearTimeout(changeTimer);
      inventoryBus.removeEventListener("change", onInventoryChange);
    };
  }, [lanMode, localConfig?.enabled, localConfig?.pausedAfterRestore, localConfig?.autoSyncMinutes, syncNow]);

  return (
    <WebSyncContext.Provider
      value={{
        config,
        syncing,
        conflicts,
        lastResult,
        refreshConfig,
        syncNow,
        retryConflict,
        dismissConflict,
        resumeAfterRestore,
      }}
    >
      {children}
    </WebSyncContext.Provider>
  );
}

export function useWebSync() {
  return useContext(WebSyncContext);
}
