"use client";

import { useState } from "react";
import { confirmAction } from "@/components/ConfirmHost";
import { useInventoryContext } from "@/components/InventoryProvider";
import { Button, Field, Modal } from "@/components/ui";
import { formatDate, money, parseAmount, toDateInput } from "@/lib/format";
import { addRestorationCost, voidRestorationCost } from "@/lib/restoration";
import type { RestorationCost } from "@/lib/types";

const KIND_LABEL: Record<RestorationCost["kind"], string> = {
  materiaux: "Matériaux",
  main_oeuvre: "Main-d’œuvre",
  transport: "Transport",
  sous_traitance: "Sous-traitance",
  autre: "Autre",
};

export function RestorationForm() {
  const { restorationProductId, closeRestoration, rows, restorationCosts } = useInventoryContext();
  const row = rows.find((item) => item.id === restorationProductId);
  if (!restorationProductId || !row) return null;
  // Keyed on the product so form inputs do not leak across articles.
  return (
    <RestorationFormBody
      key={restorationProductId}
      row={row}
      restorationCosts={restorationCosts}
      closeRestoration={closeRestoration}
    />
  );
}

function RestorationFormBody({
  row,
  restorationCosts,
  closeRestoration,
}: {
  row: NonNullable<ReturnType<typeof useInventoryContext>["rows"][number]>;
  restorationCosts: ReturnType<typeof useInventoryContext>["restorationCosts"];
  closeRestoration: () => void;
}) {
  const [kind, setKind] = useState<RestorationCost["kind"]>("materiaux");
  const [date, setDate] = useState(() => toDateInput(new Date().toISOString()));
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const costs = restorationCosts
    .filter((item) => item.productId === row.id)
    .sort((a, b) => b.date.localeCompare(a.date));

  async function submit() {
    setBusy(true);
    setError("");
    try {
      await addRestorationCost({
        productId: row.id,
        kind,
        date: `${date}T12:00:00`,
        description,
        amount: parseAmount(amount),
      });
      setDescription("");
      setAmount("");
      setBusy(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’ajouter ce coût.");
      setBusy(false);
    }
  }

  async function remove(id: string) {
    const accepted = await confirmAction({
      title: "Annuler ce coût",
      text: "Il restera traçable, mais ne comptera plus dans la marge.",
      confirmLabel: "Annuler le coût",
      danger: true,
    });
    if (accepted) await voidRestorationCost(id);
  }

  return (
    <Modal
      open
      onClose={closeRestoration}
      wide
      title="Restauration"
      subtitle={`${row.reference} · ${row.name}`}
    >
      <form className="form-stack" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <div className="three-col">
          <Field label="Nature">
            <select value={kind} onChange={(event) => setKind(event.target.value as RestorationCost["kind"])}>
              {Object.entries(KIND_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </Field>
          <Field label="Date"><input type="date" required value={date} onChange={(event) => setDate(event.target.value)} /></Field>
          <Field label="Montant"><input type="number" min="0.01" step="0.01" required value={amount} onChange={(event) => setAmount(event.target.value)} /></Field>
        </div>
        <Field label="Description"><input required value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Vernis, transport atelier..." /></Field>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <div className="page-actions"><Button type="submit" disabled={busy}>Ajouter le coût</Button></div>
      </form>
      {costs.length ? (
        <div className="mini-journal">
          <h3>Coûts enregistrés</h3>
          <ul>
            {costs.map((cost) => (
              <li key={cost.id} className={cost.voidedAt ? "is-voided" : undefined}>
                <span>{formatDate(cost.date)}</span>
                <span>{KIND_LABEL[cost.kind]} · {cost.description}</span>
                <strong>{money(cost.amountCents / 100)}</strong>
                {!cost.voidedAt ? <button type="button" className="text-btn" onClick={() => void remove(cost.id)}>Annuler</button> : <span>Annulé</span>}
              </li>
            ))}
          </ul>
          <p className="recap">Total actif : <strong>{money(row.restorationCost ?? 0)}</strong></p>
        </div>
      ) : null}
      <footer className="modal-actions"><span /><Button type="button" variant="ghost" onClick={closeRestoration}>Fermer</Button></footer>
    </Modal>
  );
}
