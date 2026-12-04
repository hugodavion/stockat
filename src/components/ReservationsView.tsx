"use client";

import { useMemo, useState } from "react";
import { confirmAction } from "@/components/ConfirmHost";
import { useInventoryContext } from "@/components/InventoryProvider";
import { Button, Empty } from "@/components/ui";
import { cancelReservation } from "@/lib/reservations";
import { formatDate, money, qty } from "@/lib/format";

export function ReservationsView() {
  const { reservations, rows, parties, openProduct, openSale, ready } = useInventoryContext();
  const [showClosed, setShowClosed] = useState(false);
  const [error, setError] = useState("");
  const byProduct = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows]);
  const byParty = useMemo(() => new Map(parties.map((party) => [party.id, party])), [parties]);
  const filtered = [...reservations]
    .filter((item) => showClosed || item.status === "active")
    .sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));

  async function cancel(id: string) {
    const accepted = await confirmAction({
      title: "Annuler la réservation",
      text: "L’article redevient disponible à la vente. L’acompte reste inscrit dans l’historique.",
      confirmLabel: "Annuler la réservation",
      danger: true,
    });
    if (!accepted) return;
    try {
      await cancelReservation(id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’annuler la réservation.");
    }
  }

  if (!ready) return <div className="page-loading">Chargement des réservations...</div>;
  return (
    <div className="page">
      <header className="page-head">
        <div><p className="eyebrow">Suivi client</p><h1>Réservations</h1></div>
        <Button variant="secondary" onClick={() => setShowClosed((value) => !value)}>
          {showClosed ? "Actives seulement" : "Voir l’historique"}
        </Button>
      </header>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      {!filtered.length ? (
        <Empty title="Aucune réservation" text="Depuis une fiche article, choisissez Réserver puis le client et l’échéance." />
      ) : (
        <div className="table-wrap">
          <table className="ledger">
            <thead><tr><th>Échéance</th><th>Article</th><th>Client</th><th>Quantité</th><th>Acompte</th><th>État</th><th /></tr></thead>
            <tbody>
              {filtered.map((reservation) => {
                const product = byProduct.get(reservation.productId);
                return (
                  <tr key={reservation.id} className={reservation.status !== "active" ? "is-voided" : undefined}>
                    <td>{formatDate(reservation.expiresAt)}</td>
                    <td><button type="button" className="linkish" onClick={() => openProduct(reservation.productId)}>{product ? `${product.reference} · ${product.name}` : "Article archivé"}</button></td>
                    <td>{byParty.get(reservation.partyId)?.name ?? "Client supprimé"}</td>
                    <td>{qty(reservation.quantity)}</td>
                    <td>{money(reservation.depositCents / 100)}</td>
                    <td><span className="pill status-reserve">{reservation.status === "active" ? "Active" : reservation.status === "converted" ? "Vendue" : reservation.status === "expired" ? "Expirée" : "Annulée"}</span></td>
                    <td className="num">
                      {reservation.status === "active" ? (
                        <>
                          <button type="button" className="text-btn" onClick={() => openSale(reservation.productId, reservation.id)}>Vendre</button>
                          <button type="button" className="text-btn" onClick={() => void cancel(reservation.id)}>Annuler</button>
                        </>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
