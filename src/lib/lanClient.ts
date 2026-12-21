import { isDesktop, type WebSyncConfig } from "@/lib/desktop";
import type {
  DayClosure,
  InventoryCount,
  InventorySession,
  Movement,
  Party,
  Product,
  Reservation,
  RestorationCost,
  Sale,
  Settings,
  TextSize,
  WebOrder,
} from "@/lib/types";
import type { BackupFile } from "@/lib/backupValidation";

export type LanRpcMethod =
  | "saveSettings"
  | "renameCategory"
  | "removeCategory"
  | "saveProductFormLan"
  | "setProductArchived"
  | "syncProductStatus"
  | "importArticles"
  | "saveMovement"
  | "voidMovement"
  | "saveLotPurchase"
  | "saveSale"
  | "voidSale"
  | "saveReservation"
  | "cancelReservation"
  | "expireReservations"
  | "saveDeposit"
  | "recordPayout"
  | "cancelPayout"
  | "returnToDepositor"
  | "addRestorationCost"
  | "voidRestorationCost"
  | "startInventorySession"
  | "recordInventoryCount"
  | "completeInventorySession"
  | "completeInventoryWithCounts"
  | "cancelInventorySession"
  | "upsertParty"
  | "saveParty"
  | "deleteParty"
  | "markWishNotified"
  | "setProductsWebPublished"
  | "publishAllSellableProducts"
  | "webSyncNow"
  | "webSyncRetryConflict"
  | "webSyncDismissConflict"
  | "webSyncResumeAfterRestore";

export type LanStateSnapshot = {
  version: number;
  products: Product[];
  movements: Movement[];
  parties: Party[];
  sales: Sale[];
  reservations: Reservation[];
  restorationCosts: RestorationCost[];
  inventorySessions: InventorySession[];
  inventoryCounts: InventoryCount[];
  settings: Settings;
  closures: DayClosure[];
  webOrders: WebOrder[];
  webSync: {
    config: WebSyncConfig | null;
    syncing: boolean;
  };
};

export type LocalDevicePrefs = {
  articlesView?: "cartes" | "tableau";
  textSize?: TextSize;
};

const DEVICE_PREFS_KEY = "stockat.lan.prefs.v1";

/** True when running in a phone/tablet browser served by Stockat's LAN server. */
export function isLanClient(): boolean {
  if (typeof document === "undefined" || isDesktop()) return false;
  return Boolean(document.querySelector('meta[name="stockat-lan"][content="1"]'));
}

export function getLocalDevicePrefs(): LocalDevicePrefs {
  if (typeof window === "undefined") return {};
  try {
    const raw = JSON.parse(window.localStorage.getItem(DEVICE_PREFS_KEY) || "{}");
    if (!raw || typeof raw !== "object") return {};
    return {
      articlesView: raw.articlesView === "tableau" ? "tableau" : raw.articlesView === "cartes" ? "cartes" : undefined,
      textSize:
        raw.textSize === "normal" || raw.textSize === "grand" || raw.textSize === "tres-grand"
          ? raw.textSize
          : undefined,
    };
  } catch {
    return {};
  }
}

export function setLocalDevicePrefs(partial: Partial<LocalDevicePrefs>): LocalDevicePrefs {
  const next = { ...getLocalDevicePrefs(), ...partial };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(DEVICE_PREFS_KEY, JSON.stringify(next));
    } catch {
      // Storage unavailable (private browsing quota).
    }
  }
  return next;
}

function redirectToPair() {
  if (typeof window !== "undefined" && window.location.pathname !== "/pair") {
    window.location.replace("/pair");
  }
}

export async function lanFetchState(): Promise<LanStateSnapshot> {
  const res = await fetch("/api/lan/state", {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  if (res.status === 401) {
    redirectToPair();
    throw new Error("Session expirée. Reconnectez cet appareil.");
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || "Impossible de joindre l’ordinateur.");
  }
  return (await res.json()) as LanStateSnapshot;
}

export async function lanRpc<T>(method: LanRpcMethod, args?: unknown): Promise<T> {
  const res = await fetch("/api/lan/rpc", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Stockat-Lan": "1",
    },
    body: JSON.stringify({ method, args }),
    cache: "no-store",
  });
  if (res.status === 401) {
    redirectToPair();
    throw new Error("Session expirée. Reconnectez cet appareil.");
  }
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; error?: string };
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || "L’opération a échoué sur l’ordinateur.");
  }
  return data.result as T;
}

export async function lanLogout(): Promise<void> {
  await fetch("/api/lan/logout", {
    method: "POST",
    headers: { "X-Stockat-Lan": "1" },
  }).catch(() => undefined);
  redirectToPair();
}

export async function lanDownloadBackup(): Promise<BackupFile> {
  const res = await fetch("/api/lan/backup", { method: "GET", cache: "no-store" });
  if (res.status === 401) {
    redirectToPair();
    throw new Error("Session expirée.");
  }
  if (!res.ok) throw new Error("Export de la sauvegarde impossible.");
  return (await res.json()) as BackupFile;
}

/** Dispatches a local refresh event inside the LAN client after an RPC completes. */
export const lanEvents = new EventTarget();
export function bumpLanRefresh() {
  lanEvents.dispatchEvent(new Event("change"));
}
