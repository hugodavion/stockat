"use client";

import { useMemo, useState } from "react";
import { confirmAction } from "@/components/ConfirmHost";
import { useInventoryContext } from "@/components/InventoryProvider";
import { Button, Field, Modal } from "@/components/ui";
import {
  cancelInventorySession,
  completeInventorySession,
  recordInventoryCount,
  startInventorySession,
} from "@/lib/inventorySessions";
import { qty } from "@/lib/format";

export function InventorySessionForm() {
  const {
    inventoryOpen,
    closeInventory,
    rows,
    inventorySessions,
    inventoryCounts,
  } = useInventoryContext();
  const draft = [...inventorySessions]
    .filter((item) => item.status === "draft")
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  if (!inventoryOpen) return null;
  return (
    <InventorySessionInner
      key={draft?.id ?? "new"}
      close={closeInventory}
      rows={rows}
      draft={draft}
      counts={draft ? inventoryCounts.filter((item) => item.sessionId === draft.id) : []}
    />
  );
}

function InventorySessionInner({
  close,
  rows,
  draft,
  counts,
}: {
  close: () => void;
  rows: ReturnType<typeof useInventoryContext>["rows"];
  draft: ReturnType<typeof useInventoryContext>["inventorySessions"][number] | undefined;
  counts: ReturnType<typeof useInventoryContext>["inventoryCounts"];
}) {
  const locations = useMemo(
    () => [...new Set(rows.map((row) => row.storageLocation?.trim()).filter(Boolean) as string[])].sort(),
    [rows],
  );
  const [label, setLabel] = useState("");
  const [location, setLocation] = useState("");
  const [values, setValues] = useState<Record<string, string>>(
    () => Object.fromEntries(counts.map((count) => [count.productId, count.countedQuantity == null ? "" : String(count.countedQuantity)])),
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const byProduct = new Map(rows.map((row) => [row.id, row]));

  async function start() {
    setBusy(true);
    setError("");
    try {
      const selected = rows.filter((row) => !location || row.storageLocation === location);
      await startInventorySession({
        label,
        locationFilter: location,
        productIds: selected.map((row) => row.id),
      });
      setBusy(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de démarrer l’inventaire.");
      setBusy(false);
    }
  }

  async function finish() {
    if (!draft) return;
    setBusy(true);
    setError("");
    try {
      for (const count of counts) {
        const value = (values[count.productId] ?? "").trim();
        // Reject blank inputs explicitly: Number("") is 0 and would wipe uncounted stock.
        if (!value) throw new Error("Saisissez un comptage entier pour chaque article.");
        const parsed = Number(value);
        if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error("Saisissez un comptage entier pour chaque article.");
        await recordInventoryCount(draft.id, count.productId, parsed);
      }
      await completeInventorySession(draft.id);
      close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de terminer l’inventaire.");
      setBusy(false);
    }
  }

  async function cancel() {
    if (!draft) return;
    const accepted = await confirmAction({
      title: "Abandonner cet inventaire",
      text: "Aucun mouvement de stock ne sera créé.",
      confirmLabel: "Abandonner",
      danger: true,
    });
    if (accepted) await cancelInventorySession(draft.id);
  }

  return (
    <Modal open onClose={close} wide title="Inventaire guidé" subtitle="Comptez le stock réel, puis appliquez les écarts en une seule fois.">
      {!draft ? (
        <form className="form-stack" onSubmit={(event) => { event.preventDefault(); void start(); }}>
          <Field label="Nom de l’inventaire"><input value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Inventaire boutique" /></Field>
          <Field label="Emplacement">
            <select value={location} onChange={(event) => setLocation(event.target.value)}>
              <option value="">Tous les emplacements</option>
              {locations.map((item) => <option key={item}>{item}</option>)}
            </select>
          </Field>
          <p className="muted">{rows.filter((row) => !location || row.storageLocation === location).length} article(s) à compter.</p>
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          <footer className="modal-actions"><Button type="button" variant="ghost" onClick={close}>Fermer</Button><Button type="submit" disabled={busy || rows.length === 0}>Démarrer</Button></footer>
        </form>
      ) : (
        <div className="form-stack">
          <p className="recap"><strong>{draft.label}</strong>{draft.locationFilter ? ` · ${draft.locationFilter}` : ""}</p>
          <div className="inventory-counts">
            {counts.map((count) => {
              const product = byProduct.get(count.productId);
              return (
                <label key={count.id} className="inventory-count">
                  <span><strong>{product?.reference}</strong><small>{product?.name} · attendu {qty(count.expectedQuantity)}</small></span>
                  <input aria-label={`Comptage ${product?.name}`} type="number" min="0" step="1" value={values[count.productId] ?? ""} onChange={(event) => setValues((current) => ({ ...current, [count.productId]: event.target.value }))} />
                </label>
              );
            })}
          </div>
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          <footer className="modal-actions">
            <Button type="button" variant="ghost" onClick={() => void cancel()}>Abandonner</Button>
            <Button type="button" disabled={busy || counts.length === 0} onClick={() => void finish()}>Valider les écarts</Button>
          </footer>
        </div>
      )}
    </Modal>
  );
}
