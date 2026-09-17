"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui";
import { useInventoryContext } from "@/components/InventoryProvider";
import { formatDate } from "@/lib/format";
import { money } from "@/lib/format";
import { qty } from "@/lib/format";
import { splitMovementMoney } from "@/lib/vat";

export function ReceiptPrint() {
  const { receiptId, closeReceipt, movements, products, parties, settings } = useInventoryContext();
  const move = movements.find((item) => item.id === receiptId);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!receiptId || !move) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.classList.add("printing-receipt");
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeReceipt();
    };
    document.addEventListener("keydown", onKeyDown);
    dialog.current?.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.classList.remove("printing-receipt");
      previous?.focus();
    };
  }, [closeReceipt, move, receiptId]);

  if (!receiptId || !move) return null;
  const product = products.find((item) => item.id === move.productId);
  const party = parties.find((item) => item.id === move.partyId);
  const amounts = splitMovementMoney(move);
  const unit = splitMovementMoney({ ...move, quantity: 1 });
  const shop = move.businessName || settings?.businessName || "Stockat";

  return (
    <div className="receipt-root">
      <button className="modal-backdrop no-print" aria-label="Fermer" onClick={closeReceipt} type="button" />
      <div ref={dialog} className="receipt-panel" role="dialog" aria-modal="true" aria-labelledby="receipt-title">
        <header className="modal-head no-print">
          <div>
            <h2 id="receipt-title">Bon de vente</h2>
            <p>A imprimer ou enregistrer en PDF depuis la boite d'impression.</p>
          </div>
          <div className="page-actions">
            <Button type="button" variant="secondary" data-initial-focus onClick={closeReceipt}>
              Fermer
            </Button>
            <Button type="button" onClick={() => window.print()}>
              Imprimer
            </Button>
          </div>
        </header>
        <article className="receipt-sheet">
          <header className="receipt-brand">
            <strong>{shop}</strong>
            {move.businessOwnerName || settings?.ownerName ? <span>{move.businessOwnerName || settings?.ownerName}</span> : null}
            {move.businessAddress || settings?.address ? <span>{move.businessAddress || settings?.address}</span> : null}
            {move.businessPhone || settings?.phone ? <span>{move.businessPhone || settings?.phone}</span> : null}
            {move.businessSiret || settings?.siret ? <span>SIRET {move.businessSiret || settings?.siret}</span> : null}
          </header>
          <h1>Bon de vente</h1>
          <p className="receipt-meta">
            {formatDate(move.date)}
            {` · N° ${move.receiptNumber ?? move.id.slice(0, 8).toUpperCase()}`}
          </p>
          <section className="receipt-party">
            <h2>Client</h2>
            <p>
              {move.party || party?.name || "Client de passage"}
              {move.partyAddress || party?.address ? (
                <>
                  <br />
                  {move.partyAddress || party?.address}
                </>
              ) : null}
              {move.partyPhone || party?.phone ? (
                <>
                  <br />
                  {move.partyPhone || party?.phone}
                </>
              ) : null}
            </p>
          </section>
          <table className="receipt-table">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Designation</th>
                <th className="num">Qte</th>
                <th className="num">Prix unit.</th>
                <th className="num">Montant</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{move.productReference || product?.reference || ""}</td>
                <td>
                  {move.productName || product?.name || "Article"}
                  {move.note ? <small>{move.note}</small> : null}
                </td>
                <td className="num">{qty(move.quantity)}</td>
                <td className="num">{money(unit.ttc)}</td>
                <td className="num">{money(amounts.ttc)}</td>
              </tr>
            </tbody>
          </table>
          <dl className="receipt-totals">
            <div>
              <dt>Total HT</dt>
              <dd>{money(amounts.ht)}</dd>
            </div>
            <div>
              <dt>TVA {amounts.rate}%</dt>
              <dd>{money(amounts.vat)}</dd>
            </div>
            <div className="total">
              <dt>Total TTC</dt>
              <dd>{money(amounts.ttc)}</dd>
            </div>
          </dl>
          <p className="receipt-foot">
            {move.pricesAreTtc === 0
              ? "Les prix saisis dans le registre sont hors taxes."
              : "Les prix indiques sont TTC."}{" "}
            Document remis au client.
          </p>
        </article>
      </div>
    </div>
  );
}
