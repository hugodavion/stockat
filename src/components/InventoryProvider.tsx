"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { bumpInventory, db, ensureSettings, inventoryBus } from "@/lib/db";
import { buildRows, buildStats } from "@/lib/stock";
import { closePastDays, setLanClosuresCache } from "@/lib/closuresStore";
import { expireReservations } from "@/lib/reservations";
import { getLocalDevicePrefs, isLanClient, lanEvents, lanFetchState, type LanStateSnapshot } from "@/lib/lanClient";
import type {
  DayClosure,
  InventoryStats,
  InventoryCount,
  InventorySession,
  Movement,
  MovementReason,
  MovementType,
  Party,
  Product,
  ProductRow,
  Reservation,
  RestorationCost,
  Sale,
  Settings,
  WebOrder,
} from "@/lib/types";

export type MovementPreset = {
  type?: MovementType;
  productId?: string;
  reason?: MovementReason;
  movementId?: string;
};

type InventoryContextValue = {
  productOpen: boolean;
  productId: string | null;
  movementPreset: MovementPreset | null;
  saleOpen: boolean;
  saleInitialProductId: string | null;
  saleReservationId: string | null;
  reservationProductId: string | null;
  restorationProductId: string | null;
  inventoryOpen: boolean;
  lotPurchaseOpen: boolean;
  labelProductIds: string[] | null;
  adjustId: string | null;
  receiptId: string | null;
  openProduct: (id?: string) => void;
  closeProduct: () => void;
  openMovement: (preset?: MovementPreset) => void;
  closeMovement: () => void;
  openSale: (productId?: string, reservationId?: string) => void;
  closeSale: () => void;
  openReservation: (productId: string) => void;
  closeReservation: () => void;
  openRestoration: (productId: string) => void;
  closeRestoration: () => void;
  openInventory: () => void;
  closeInventory: () => void;
  openLotPurchase: () => void;
  closeLotPurchase: () => void;
  openLabel: (productId: string) => void;
  openLabels: (productIds: string[]) => void;
  closeLabel: () => void;
  openAdjust: (productId: string) => void;
  closeAdjust: () => void;
  openReceipt: (id: string) => void;
  closeReceipt: () => void;
  products: Product[];
  movements: Movement[];
  parties: Party[];
  sales: Sale[];
  reservations: Reservation[];
  restorationCosts: RestorationCost[];
  inventorySessions: InventorySession[];
  inventoryCounts: InventoryCount[];
  closures: DayClosure[];
  webOrders: WebOrder[];
  webSyncState: LanStateSnapshot["webSync"] | null;
  lanDisconnected: boolean;
  settings: Settings | undefined;
  rows: ProductRow[];
  stats: InventoryStats;
  alerts: ProductRow[];
  recent: Movement[];
  ready: boolean;
  bootError: string | null;
  refresh: () => void;
};

const InventoryContext = createContext<InventoryContextValue | null>(null);

export function InventoryProvider({ children }: { children: ReactNode }) {
  const [productOpen, setProductOpen] = useState(false);
  const [productId, setProductId] = useState<string | null>(null);
  const [movementPreset, setMovementPreset] = useState<MovementPreset | null>(null);
  const [saleOpen, setSaleOpen] = useState(false);
  const [saleInitialProductId, setSaleInitialProductId] = useState<string | null>(null);
  const [saleReservationId, setSaleReservationId] = useState<string | null>(null);
  const [reservationProductId, setReservationProductId] = useState<string | null>(null);
  const [restorationProductId, setRestorationProductId] = useState<string | null>(null);
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [lotPurchaseOpen, setLotPurchaseOpen] = useState(false);
  const [labelProductIds, setLabelProductIds] = useState<string[] | null>(null);
  const [adjustId, setAdjustId] = useState<string | null>(null);
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [restorationCosts, setRestorationCosts] = useState<RestorationCost[]>([]);
  const [inventorySessions, setInventorySessions] = useState<InventorySession[]>([]);
  const [inventoryCounts, setInventoryCounts] = useState<InventoryCount[]>([]);
  const [closures, setClosures] = useState<DayClosure[]>([]);
  const [webOrders, setWebOrders] = useState<WebOrder[]>([]);
  const [webSyncState, setWebSyncState] = useState<LanStateSnapshot["webSync"] | null>(null);
  const [lanDisconnected, setLanDisconnected] = useState(false);
  const [settings, setSettings] = useState<Settings | undefined>();
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);

  const openProduct = useCallback((id?: string) => {
    setProductId(id ?? null);
    setProductOpen(true);
  }, []);
  const closeProduct = useCallback(() => {
    setProductOpen(false);
    setProductId(null);
  }, []);
  const openMovement = useCallback((preset?: MovementPreset) => {
    if (preset?.type === "sortie" && preset.reason === "vente" && !preset.movementId) {
      setSaleInitialProductId(preset.productId ?? null);
      setSaleReservationId(null);
      setSaleOpen(true);
      return;
    }
    setMovementPreset(preset ?? {});
  }, []);
  const closeMovement = useCallback(() => setMovementPreset(null), []);
  const openSale = useCallback((productId?: string, reservationId?: string) => {
    setSaleInitialProductId(productId ?? null);
    setSaleReservationId(reservationId ?? null);
    setSaleOpen(true);
  }, []);
  const closeSale = useCallback(() => {
    setSaleOpen(false);
    setSaleInitialProductId(null);
    setSaleReservationId(null);
  }, []);
  const openReservation = useCallback((productId: string) => setReservationProductId(productId), []);
  const closeReservation = useCallback(() => setReservationProductId(null), []);
  const openRestoration = useCallback((productId: string) => setRestorationProductId(productId), []);
  const closeRestoration = useCallback(() => setRestorationProductId(null), []);
  const openInventory = useCallback(() => setInventoryOpen(true), []);
  const closeInventory = useCallback(() => setInventoryOpen(false), []);
  const openLotPurchase = useCallback(() => {
    // The lot window replaces the single purchase window when opened from it.
    setMovementPreset(null);
    setLotPurchaseOpen(true);
  }, []);
  const closeLotPurchase = useCallback(() => setLotPurchaseOpen(false), []);
  const openLabel = useCallback((productId: string) => setLabelProductIds([productId]), []);
  const openLabels = useCallback((productIds: string[]) => setLabelProductIds(productIds.length ? productIds : null), []);
  const closeLabel = useCallback(() => setLabelProductIds(null), []);
  const openAdjust = useCallback((id: string) => setAdjustId(id), []);
  const closeAdjust = useCallback(() => setAdjustId(null), []);
  const openReceipt = useCallback((id: string) => setReceiptId(id), []);
  const closeReceipt = useCallback(() => setReceiptId(null), []);

  useEffect(() => {
    let cancelled = false;
    const lanMode = isLanClient();
    let inFlight = false;
    let pendingReload = false;

    async function loadLan() {
      if (inFlight) {
        pendingReload = true;
        return;
      }
      inFlight = true;
      try {
        const snap = await lanFetchState();
        if (cancelled) return;
        const local = getLocalDevicePrefs();
        const mergedSettings: Settings = {
          ...snap.settings,
          articlesView: local.articlesView ?? "cartes",
          textSize: local.textSize ?? "normal",
        };
        setLanClosuresCache(mergedSettings.closeDays === true, snap.closures);
        setProducts(snap.products);
        setMovements(snap.movements);
        setSettings((previous) =>
          previous && JSON.stringify(previous) === JSON.stringify(mergedSettings) ? previous : mergedSettings,
        );
        setParties(snap.parties);
        setSales(snap.sales);
        setReservations(snap.reservations);
        setRestorationCosts(snap.restorationCosts);
        setInventorySessions(snap.inventorySessions);
        setInventoryCounts(snap.inventoryCounts);
        setClosures(snap.closures);
        setWebOrders(snap.webOrders);
        setWebSyncState(snap.webSync);
        setLanDisconnected(false);
        setBootError(null);
        setReady(true);
      } catch (error) {
        if (cancelled) return;
        setLanDisconnected(true);
        setBootError(error instanceof Error ? error.message : "Impossible de joindre l’ordinateur.");
        setReady(true);
      } finally {
        inFlight = false;
        if (pendingReload && !cancelled) {
          pendingReload = false;
          void loadLan();
        }
      }
    }

    async function load() {
      if (lanMode) {
        await loadLan();
        return;
      }
      try {
        const nextSettings = await Promise.race([
          ensureSettings(),
          new Promise<never>((_, reject) => {
            window.setTimeout(() => reject(new Error("timeout")), 8000);
          }),
        ]);
        await expireReservations();
        // Optional day closures of the receipts book; a failure must never stop the app from loading.
        await closePastDays().catch((error: unknown) => console.error(error));
        const [
          nextProducts, nextMovements, nextParties, nextSales, nextReservations, nextCosts,
          nextSessions, nextCounts, nextClosures, nextWebOrders,
        ] = await Promise.all([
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
        if (cancelled) return;
        setProducts(nextProducts);
        setMovements(nextMovements);
        // Garde la meme reference si rien n'a change : evite des recalculs en cascade.
        setSettings((previous) =>
          previous && JSON.stringify(previous) === JSON.stringify(nextSettings) ? previous : nextSettings,
        );
        setParties(nextParties);
        setSales(nextSales);
        setReservations(nextReservations);
        setRestorationCosts(nextCosts);
        setInventorySessions(nextSessions);
        setInventoryCounts(nextCounts);
        setClosures(nextClosures);
        setWebOrders(nextWebOrders);
        setBootError(null);
        setReady(true);
      } catch (error) {
        console.error(error);
        if (cancelled) return;
        setBootError(
          error instanceof Error && error.message === "timeout"
            ? "Stockat met trop de temps à s’ouvrir."
            : "Impossible d’ouvrir vos données sur cet ordinateur.",
        );
        setReady(true);
      }
    }

    void load();
    const onChange = () => {
      void load();
    };
    inventoryBus.addEventListener("change", onChange);
    lanEvents.addEventListener("change", onChange);

    let sse: EventSource | null = null;
    let sseOpenedOnce = false;
    if (lanMode && typeof EventSource !== "undefined") {
      sse = new EventSource("/api/lan/events");
      sse.addEventListener("open", () => {
        if (cancelled) return;
        setLanDisconnected(false);
        if (sseOpenedOnce) {
          void loadLan();
        } else {
          sseOpenedOnce = true;
        }
      });
      sse.addEventListener("change", () => {
        void loadLan();
      });
      sse.addEventListener("error", () => {
        if (cancelled) return;
        setLanDisconnected(true);
        // Probe state so a 401 from a revoked session redirects to /pair immediately.
        void loadLan();
      });
    }

    return () => {
      cancelled = true;
      inventoryBus.removeEventListener("change", onChange);
      lanEvents.removeEventListener("change", onChange);
      sse?.close();
    };
  }, []);

  const rows = useMemo(
    () => buildRows(products, movements, false, reservations, restorationCosts),
    [products, movements, reservations, restorationCosts],
  );
  const stats = useMemo(
    () => buildStats(products, rows, movements, sales, settings?.marginMode, settings),
    [products, rows, movements, sales, settings],
  );
  const alerts = useMemo(
    () => rows.filter((row) => row.isAlert).sort((a, b) => a.available - b.available),
    [rows],
  );
  const recent = useMemo(
    () => [...movements].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8),
    [movements],
  );

  const value = useMemo(
    () => ({
      productOpen,
      productId,
      movementPreset,
      saleOpen,
      saleInitialProductId,
      saleReservationId,
      reservationProductId,
      restorationProductId,
      inventoryOpen,
      lotPurchaseOpen,
      labelProductIds,
      adjustId,
      receiptId,
      openProduct,
      closeProduct,
      openMovement,
      closeMovement,
      openSale,
      closeSale,
      openReservation,
      closeReservation,
      openRestoration,
      closeRestoration,
      openInventory,
      closeInventory,
      openLotPurchase,
      closeLotPurchase,
      openLabel,
      openLabels,
      closeLabel,
      openAdjust,
      closeAdjust,
      openReceipt,
      closeReceipt,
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
      webSyncState,
      lanDisconnected,
      settings,
      rows,
      stats,
      alerts,
      recent,
      ready,
      bootError,
      refresh: bumpInventory,
    }),
    [
      productOpen,
      productId,
      movementPreset,
      saleOpen,
      saleInitialProductId,
      saleReservationId,
      reservationProductId,
      restorationProductId,
      inventoryOpen,
      lotPurchaseOpen,
      labelProductIds,
      adjustId,
      receiptId,
      openProduct,
      closeProduct,
      openMovement,
      closeMovement,
      openSale,
      closeSale,
      openReservation,
      closeReservation,
      openRestoration,
      closeRestoration,
      openInventory,
      closeInventory,
      openLotPurchase,
      closeLotPurchase,
      openLabel,
      openLabels,
      closeLabel,
      openAdjust,
      closeAdjust,
      openReceipt,
      closeReceipt,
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
      webSyncState,
      lanDisconnected,
      settings,
      rows,
      stats,
      alerts,
      recent,
      ready,
      bootError,
    ],
  );

  return <InventoryContext.Provider value={value}>{children}</InventoryContext.Provider>;
}

export function useInventoryContext() {
  const context = useContext(InventoryContext);
  if (!context) throw new Error("InventoryProvider manquant");
  return context;
}

export function useInventory() {
  return useInventoryContext();
}
