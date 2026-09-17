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
import type {
  InventoryStats,
  Movement,
  MovementReason,
  MovementType,
  Party,
  Product,
  ProductRow,
  Settings,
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
  adjustId: string | null;
  receiptId: string | null;
  openProduct: (id?: string) => void;
  closeProduct: () => void;
  openMovement: (preset?: MovementPreset) => void;
  closeMovement: () => void;
  openAdjust: (productId: string) => void;
  closeAdjust: () => void;
  openReceipt: (id: string) => void;
  closeReceipt: () => void;
  products: Product[];
  movements: Movement[];
  parties: Party[];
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
  const [adjustId, setAdjustId] = useState<string | null>(null);
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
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
    setMovementPreset(preset ?? {});
  }, []);
  const closeMovement = useCallback(() => setMovementPreset(null), []);
  const openAdjust = useCallback((id: string) => setAdjustId(id), []);
  const closeAdjust = useCallback(() => setAdjustId(null), []);
  const openReceipt = useCallback((id: string) => setReceiptId(id), []);
  const closeReceipt = useCallback(() => setReceiptId(null), []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const nextSettings = await Promise.race([
          ensureSettings(),
          new Promise<never>((_, reject) => {
            window.setTimeout(() => reject(new Error("timeout")), 8000);
          }),
        ]);
        const [nextProducts, nextMovements, nextParties] = await Promise.all([
          db.products.toArray(),
          db.movements.toArray(),
          db.parties.toArray(),
        ]);
        if (cancelled) return;
        setProducts(nextProducts);
        setMovements(nextMovements);
        setSettings(nextSettings);
        setParties(nextParties);
        setBootError(null);
        setReady(true);
      } catch (error) {
        console.error(error);
        if (cancelled) return;
        setBootError(
          error instanceof Error && error.message === "timeout"
            ? "Le registre met trop de temps à s’ouvrir."
            : "Impossible d’ouvrir le registre sur cet ordinateur.",
        );
        setReady(true);
      }
    }
    void load();
    const onChange = () => {
      void load();
    };
    inventoryBus.addEventListener("change", onChange);
    return () => {
      cancelled = true;
      inventoryBus.removeEventListener("change", onChange);
    };
  }, []);

  const rows = useMemo(() => buildRows(products, movements), [products, movements]);
  const stats = useMemo(
    () => buildStats(products, rows, movements),
    [products, rows, movements],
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
      adjustId,
      receiptId,
      openProduct,
      closeProduct,
      openMovement,
      closeMovement,
      openAdjust,
      closeAdjust,
      openReceipt,
      closeReceipt,
      products,
      movements,
      parties,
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
      adjustId,
      receiptId,
      openProduct,
      closeProduct,
      openMovement,
      closeMovement,
      openAdjust,
      closeAdjust,
      openReceipt,
      closeReceipt,
      products,
      movements,
      parties,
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
