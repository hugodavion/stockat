"use client";

import { Button } from "@/components/ui";
import type { useInventoryContext } from "@/components/InventoryProvider";
import type { useInventory } from "@/hooks/useInventory";
import type { Product } from "@/lib/types";

/** Footer action buttons for the ProductForm modal. */
export function ProductFormActions({
  existing,
  row,
  busy,
  photosLoaded,
  closeProduct,
  openMovement,
  openAdjust,
  openReservation,
  openRestoration,
  openLabel,
  onToggleArchive,
}: {
  existing?: Product;
  row?: ReturnType<typeof useInventory>["rows"][number];
  busy: boolean;
  photosLoaded: boolean;
  closeProduct: () => void;
  openMovement: ReturnType<typeof useInventoryContext>["openMovement"];
  openAdjust: (id: string) => void;
  openReservation: (id: string) => void;
  openRestoration: (id: string) => void;
  openLabel: (id: string) => void;
  onToggleArchive: () => void;
}) {
  return (
    <footer className="modal-actions">
      {existing ? (
        <>
          <Button
            type="button"
            variant="entry"
            onClick={() => {
              closeProduct();
              openMovement({ type: "entree", productId: existing.id, reason: "achat" });
            }}
          >
            Achat
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={(row?.sellable ?? row?.available ?? 0) <= 0}
            onClick={() => {
              closeProduct();
              openReservation(existing.id);
            }}
          >
            Réserver
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              closeProduct();
              openRestoration(existing.id);
            }}
          >
            Restauration
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              closeProduct();
              openLabel(existing.id);
            }}
          >
            Étiquette
          </Button>
          <Button
            type="button"
            variant="exit"
            onClick={() => {
              closeProduct();
              openMovement({ type: "sortie", productId: existing.id, reason: "vente" });
            }}
          >
            Vente
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              closeProduct();
              openAdjust(existing.id);
            }}
          >
            Corriger le stock
          </Button>
          <Button type="button" variant="ghost" onClick={onToggleArchive}>
            {existing.archived === 1 ? "Restaurer" : "Archiver"}
          </Button>
        </>
      ) : (
        <span />
      )}
      <Button type="submit" disabled={busy || !photosLoaded}>
        Enregistrer
      </Button>
    </footer>
  );
}
