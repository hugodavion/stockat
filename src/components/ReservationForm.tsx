"use client";

import { useState } from "react";
import { Button, Field, Modal } from "@/components/ui";
import { useInventoryContext } from "@/components/InventoryProvider";
import { parseAmount, parseQty } from "@/lib/format";
import { saveReservation } from "@/lib/reservations";
import type { PaymentMethod } from "@/lib/types";

function defaultExpiry() {
  const date = new Date();
  date.setDate(date.getDate() + 7);
  return date.toISOString().slice(0, 10);
}

export function ReservationForm() {
  const { reservationProductId, closeReservation, rows, parties } = useInventoryContext();
  const row = rows.find((item) => item.id === reservationProductId);
  if (!reservationProductId || !row) return null;
  // Keyed on the product so state and busy flag reset cleanly on every opening.
  return (
    <ReservationFormBody
      key={reservationProductId}
      row={row}
      parties={parties}
      closeReservation={closeReservation}
    />
  );
}

function ReservationFormBody({
  row,
  parties,
  closeReservation,
}: {
  row: NonNullable<ReturnType<typeof useInventoryContext>["rows"][number]>;
  parties: ReturnType<typeof useInventoryContext>["parties"];
  closeReservation: () => void;
}) {
  const [partyId, setPartyId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [expiresAt, setExpiresAt] = useState(defaultExpiry);
  const [deposit, setDeposit] = useState("0");
  const [depositPaymentMethod, setDepositPaymentMethod] = useState<PaymentMethod>("non_renseigne");
  const [depositReference, setDepositReference] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError("");
    try {
      await saveReservation({
        productId: row.id,
        partyId,
        quantity: parseQty(quantity),
        expiresAt: new Date(`${expiresAt}T23:59:59`).toISOString(),
        deposit: parseAmount(deposit),
        depositPaymentMethod,
        depositReference,
        note,
      });
      setBusy(false);
      closeReservation();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’enregistrer la réservation.");
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={closeReservation} title="Réserver un article" subtitle={`${row.reference} · ${row.name} · ${row.sellable ?? row.available} disponible`}>
      <form className="form-stack" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <Field label="Client">
          <select required value={partyId} onChange={(e) => setPartyId(e.target.value)}>
            <option value="">Choisir un client</option>
            {parties.filter((item) => item.kind === "client").map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </Field>
        <div className="two-col">
          <Field label="Quantité"><input type="number" min="1" max={row.sellable ?? row.available} step="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></Field>
          <Field label="Échéance"><input type="date" required value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} /></Field>
        </div>
        <div className="two-col">
          <Field label="Acompte"><input type="number" min="0" step="0.01" value={deposit} onChange={(e) => setDeposit(e.target.value)} /></Field>
          <Field label="Paiement acompte">
            <select value={depositPaymentMethod} onChange={(e) => setDepositPaymentMethod(e.target.value as PaymentMethod)}>
              <option value="non_renseigne">Non renseigné</option><option value="especes">Espèces</option>
              <option value="carte">Carte</option><option value="virement">Virement</option>
              <option value="cheque">Chèque</option><option value="autre">Autre</option>
            </select>
          </Field>
        </div>
        <Field label="Référence acompte"><input value={depositReference} onChange={(e) => setDepositReference(e.target.value)} /></Field>
        <Field label="Note"><textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <footer className="modal-actions"><Button type="button" variant="ghost" onClick={closeReservation}>Annuler</Button><Button type="submit" disabled={busy}>Réserver</Button></footer>
      </form>
    </Modal>
  );
}
