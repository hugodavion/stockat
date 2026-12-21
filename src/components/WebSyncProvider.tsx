"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { inventoryBus } from "@/lib/db";
import type { WebSyncConfig } from "@/lib/desktop";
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
  const [config, setConfig] = useState<WebSyncConfig | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [conflicts, setConflicts] = useState<WebOrder[]>([]);
  const [lastResult, setLastResult] = useState<WebSyncCycleResult | null>(null);
  const closingRef = useRef(false);

  const refreshConflicts = useCallback(async () => {
    try {
      setConflicts(await listWebOrderConflicts());
    } catch {
      // IndexedDB not ready yet.
    }
  }, []);

  const refreshConfig = useCallback(async () => {
    const getter = window.stockat?.webSyncGetConfig;
    if (!getter) {
      setConfig(null);
      return;
    }
    try {
      setConfig(await getter());
    } catch {
      setConfig(null);
    }
  }, []);

  const syncNow = useCallback(async (): Promise<WebSyncCycleResult | null> => {
    if (closingRef.current) return null;
    const transport = createIpcTransport();
    if (!transport) return null;
    setSyncing(true);
    try {
      const result = await runWebSyncCycle(transport);
      if (!result.skipped) {
        setLastResult(result);
        const saved = await window.stockat?.webSyncSaveStatus?.({
          lastSyncAt: result.syncedAt,
          lastSyncError: "",
        });
        if (saved) setConfig(saved);
      }
      await refreshConflicts();
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Erreur de synchronisation.";
      const saved = await window.stockat?.webSyncSaveStatus?.({ lastSyncError: message });
      if (saved) setConfig(saved);
      await refreshConflicts();
      return null;
    } finally {
      setSyncing(false);
    }
  }, [refreshConflicts]);

  const retryConflict = useCallback(
    async (externalOrderId: string) => {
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
      const transport = createIpcTransport();
      if (!transport) return;
      await dismissWebOrder(externalOrderId, reason, transport);
      await refreshConflicts();
    },
    [refreshConflicts],
  );

  const resumeAfterRestore = useCallback(async () => {
    const setter = window.stockat?.webSyncSetPausedAfterRestore;
    if (!setter) return;
    setConfig(await setter(false));
    await syncNow();
  }, [syncNow]);

  useEffect(() => {
    let alive = true;
    const getter = window.stockat?.webSyncGetConfig;
    if (getter) {
      void getter()
        .then((next) => {
          if (alive) setConfig(next);
        })
        .catch(() => {
          if (alive) setConfig(null);
        });
    }
    void listWebOrderConflicts()
      .then((next) => {
        if (alive) setConflicts(next);
      })
      .catch(() => undefined);
    const onInventory = () => {
      void listWebOrderConflicts()
        .then((next) => {
          if (alive) setConflicts(next);
        })
        .catch(() => undefined);
    };
    const onBeforeClose = () => {
      closingRef.current = true;
    };
    inventoryBus.addEventListener("change", onInventory);
    window.addEventListener("stockat:before-close", onBeforeClose);
    return () => {
      alive = false;
      inventoryBus.removeEventListener("change", onInventory);
      window.removeEventListener("stockat:before-close", onBeforeClose);
    };
  }, []);

  useEffect(() => {
    if (!config?.enabled || config.pausedAfterRestore || closingRef.current) return;
    const startupTimer = window.setTimeout(() => {
      void syncNow();
    }, 3_000);
    const minutes = config.autoSyncMinutes;
    const interval =
      minutes > 0
        ? window.setInterval(() => {
            void syncNow();
          }, minutes * 60_000)
        : null;
    return () => {
      window.clearTimeout(startupTimer);
      if (interval != null) window.clearInterval(interval);
    };
  }, [config?.enabled, config?.pausedAfterRestore, config?.autoSyncMinutes, syncNow]);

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
