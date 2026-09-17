"use client";

import { useState } from "react";
import { Button, Field, Modal } from "@/components/ui";
import { useInventoryContext } from "@/components/InventoryProvider";
import { nowIso, parseQty, qty } from "@/lib/format";
import { useInventory } from "@/hooks/useInventory";
import { saveMovement } from "@/lib/movements";
import type { ProductRow } from "@/lib/types";

export function AdjustForm() {
  const { adjustId, closeAdjust } = useInventoryContext();
  const { rows } = useInventory();
  const row = rows.find((item) => item.id === adjustId);
  if (!adjustId || !row) return null;
  return <AdjustFormInner key={adjustId} row={row} closeAdjust={closeAdjust} />;
}

function AdjustFormInner({ row, closeAdjust }: { row: ProductRow; closeAdjust: () => void }) {
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const next = parseQty(counted);
  const delta = next - row.available;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    if (counted.trim() === "" || next < 0) {
      setError("La quantité comptée doit être un nombre entier positif ou nul.");
      return;
    }
    if (delta === 0) {
      closeAdjust();
      return;
    }
    setBusy(true);
    setError("");
    try {
      await saveMovement({
        productId: row.id,
        type: delta > 0 ? "entree" : "sortie",
        reason: "inventaire",
        quantity: Math.abs(delta),
        unitPrice: 0,
        date: nowIso(),
        party: "",
        note: note.trim() || "Correction d’inventaire",
      });
      closeAdjust();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’appliquer la correction.");
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={closeAdjust}
      title="Corriger le stock"
      subtitle={`${row.reference} · ${row.name}`}
    >
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <p className="recap">Quantité actuelle dans Stockat : {qty(row.available)}</p>
        <Field label="Quantite reelle comptee">
          <input
            inputMode="numeric"
            value={counted}
            onChange={(e) => setCounted(e.target.value)}
            placeholder={String(row.available)}
          />
        </Field>
        <Field label="Note">
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {counted.trim() !== "" ? (
          <p className="recap">
            {delta === 0
              ? "Aucun ecart."
              : delta > 0
                ? `Entrée d'ajustement : +${qty(delta)}`
                : `Sortie d'ajustement : ${qty(delta)}`}
          </p>
        ) : null}
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <footer className="modal-actions">
          <span />
          <Button type="submit" disabled={busy}>Appliquer</Button>
        </footer>
      </form>
    </Modal>
  );
}
