"use client";

import { legalIdLine } from "@/lib/legalId";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { useInventoryContext } from "@/components/InventoryProvider";
import { formatDate } from "@/lib/format";
import { money } from "@/lib/format";
import { qty } from "@/lib/format";
import { deliveryOf, settlementOf } from "@/lib/settlement";
import { lineScheme, rateLabel, splitMovementMoney } from "@/lib/vat";
import { paymentsText } from "@/lib/payments";
import { DELIVERY_LABEL, paymentLabel, receiptNotes, receiptTotals } from "@/lib/receipt";

export function ReceiptPrint() {
  const { receiptId, closeReceipt, movements, products, parties, settings, sales } = useInventoryContext();
  const sale = sales.find((item) => item.id === receiptId);
  const move = movements.find((item) => item.id === receiptId) ?? movements.find((item) => item.saleId === receiptId);
  const isVoided = Boolean(sale ? sale.status === "voided" : move?.voidedAt);
  // Show the original lines of a voided sale (marked "Annulé") instead of an empty 0 € slip.
  const lines = sale
    ? movements.filter((item) => item.saleId === sale.id && (isVoided || !item.voidedAt))
    : move
      ? [move]
      : [];
  const dialog = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canPreview = typeof window !== "undefined" && Boolean(window.stockat?.previewPrint);

  const run = async (action: "preview" | "print") => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const desktop = window.stockat;
      if (action === "preview" && desktop?.previewPrint) await desktop.previewPrint();
      else if (action === "print" && desktop?.printDocument) await desktop.printDocument();
      else window.print();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!receiptId || !move) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.classList.add("printing-doc");
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeReceipt();
    };
    document.addEventListener("keydown", onKeyDown);
    dialog.current?.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.classList.remove("printing-doc");
      previous?.focus();
    };
  }, [closeReceipt, move, receiptId]);

  if (!receiptId || !move) return null;
  const party = parties.find((item) => item.id === (sale?.partyId ?? move.partyId));
  const delivery = sale
    ? deliveryOf(isVoided ? { ...sale, status: "active" } : sale, move, settings)
    : { ht: 0, vat: 0, ttc: 0, entered: 0 };
  const deliveryRate = sale?.deliveryVatRate ?? move.vatRate ?? 20;
  const totals = receiptTotals(settings, lines, { ...delivery, rate: deliveryRate });
  const vatRows = totals.byRate.map((item) => (
    <div key={item.rate}>
      <dt>{totals.mixed ? `dont TVA ${rateLabel(item.rate)}` : `TVA ${rateLabel(item.rate)}`}</dt>
      <dd>{money(item.vat)}</dd>
    </div>
  ));
  const settlement = settlementOf(Math.round(totals.ttc * 100), sale?.depositCents ?? 0);
  const receipt = receiptNotes(settings, lines);
  const shop = sale?.businessName || move.businessName || settings?.businessName || "Stockat";

  return (
    <div className="receipt-root print-root">
      <style>{"@media print { @page { size: A4; margin: 12mm; } }"}</style>
      <button className="modal-backdrop no-print" aria-label="Fermer" onClick={closeReceipt} type="button" />
      <div ref={dialog} className="receipt-panel print-panel" role="dialog" aria-modal="true" aria-labelledby="receipt-title">
        <div className="modal-scroll">
        <header className="modal-head no-print">
          <div>
            <h2 id="receipt-title">Bon de vente</h2>
            <p>Voici le bon tel qu&apos;il sera imprimé. Vérifiez l&apos;imprimante choisie avant de valider.</p>
          </div>
          <div className="page-actions">
            <Button type="button" variant="secondary" data-initial-focus onClick={closeReceipt}>
              Fermer
            </Button>
            {canPreview ? (
              <Button type="button" variant="secondary" disabled={busy} onClick={() => void run("preview")}>
                Aperçu PDF
              </Button>
            ) : null}
            <Button type="button" disabled={busy} onClick={() => void run("print")}>
              Imprimer
            </Button>
          </div>
        </header>
        {error ? (
          <p className="no-print form-error" role="alert" style={{ margin: "8px 22px 0" }}>
            {error}
          </p>
        ) : null}
        {/* On screen: an A4 page on a grey background, like the label window. */}
        <div className="receipt-preview">
        <article className="receipt-sheet print-sheet">
          <header className="receipt-brand">
            {settings?.shopLogo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={settings.shopLogo} alt="" className="receipt-logo" />
            ) : null}
            <strong>{shop}</strong>
            {sale?.businessOwnerName || move.businessOwnerName || settings?.ownerName ? <span>{sale?.businessOwnerName || move.businessOwnerName || settings?.ownerName}</span> : null}
            {sale?.businessAddress || move.businessAddress || settings?.address ? <span>{sale?.businessAddress || move.businessAddress || settings?.address}</span> : null}
            {sale?.businessPhone || move.businessPhone || settings?.phone ? <span>{sale?.businessPhone || move.businessPhone || settings?.phone}</span> : null}
            {sale?.businessSiret || move.businessSiret || settings?.siret ? <span>{legalIdLine(sale?.businessSiret || move.businessSiret || settings?.siret)}</span> : null}
          </header>
          <h1>{isVoided ? "Bon de vente (Annulé)" : "Bon de vente"}</h1>
          <p className="receipt-meta">
            {formatDate(sale?.date ?? move.date)}
            {` · N° ${sale?.receiptNumber ?? move.receiptNumber ?? move.id.slice(0, 8).toUpperCase()}`}
          </p>
          <section className="receipt-party">
            <h2>Client</h2>
            <p>
              {sale?.customerName || move.party || party?.name || "Client de passage"}
              {sale?.customerAddress || move.partyAddress || party?.address ? (
                <>
                  <br />
                  {sale?.customerAddress || move.partyAddress || party?.address}
                </>
              ) : null}
              {sale?.customerPhone || move.partyPhone || party?.phone ? (
                <>
                  <br />
                  {sale?.customerPhone || move.partyPhone || party?.phone}
                </>
              ) : null}
            </p>
          </section>
          <table className="receipt-table">
            <thead>
              <tr>
                <th>Référence</th>
                <th>Désignation</th>
                <th className="num">Qté</th>
                <th className="num">Prix unit.</th>
                <th className="num">Montant</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => {
                const product = products.find((item) => item.id === line.productId);
                const unit = splitMovementMoney({ ...line, quantity: 1 });
                const total = splitMovementMoney(line);
                return (
                  <tr key={line.id}>
                    <td>{line.productReference || product?.reference || ""}</td>
                    <td>
                      {line.productName || product?.name || "Article"}
                      {typeof line.consignmentCommissionCents === "number" ? <small>dépôt-vente</small> : null}
                      {/* Mixed slip or several rates: say which rate each line carries. */}
                      {totals.lineRates && lineScheme(line, settings) === "normale" ? <small>TVA {rateLabel(line.vatRate ?? 20)}</small> : null}
                      {line.note ? <small>{line.note}</small> : null}
                    </td>
                    <td className="num">{qty(line.quantity)}</td>
                    <td className="num">{money(unit.ttc)}</td>
                    <td className="num">{money(total.ttc)}</td>
                  </tr>
                );
              })}
              {delivery.ttc ? (
                <tr><td /><td>Livraison</td><td className="num">1</td><td className="num">{money(delivery.ttc)}</td><td className="num">{money(delivery.ttc)}</td></tr>
              ) : null}
            </tbody>
          </table>
          <dl className="receipt-totals">
            {totals.ht !== null ? (
              <div>
                <dt>Total HT</dt>
                <dd>{money(totals.ht)}</dd>
              </div>
            ) : null}
            {totals.mixed ? null : vatRows}
            <div className="total">
              <dt>{totals.hideVat ? "Total" : "Total TTC"}</dt>
              <dd>{money(totals.ttc)}</dd>
            </div>
            {/* Mixed slip: "of which VAT" under the total, margin lines carry none. */}
            {totals.mixed ? vatRows : null}
            {settlement.depositCents > 0 ? (
              <>
                <div>
                  <dt>Acompte déjà versé</dt>
                  <dd>{money(settlement.depositCents / 100)}</dd>
                </div>
                <div className="total">
                  <dt>{settlement.balanceCents < 0 ? "À rembourser" : "Reste à encaisser"}</dt>
                  <dd>{money(Math.abs(settlement.balanceCents) / 100)}</dd>
                </div>
              </>
            ) : null}
          </dl>
          {sale ? (
            <p className="receipt-meta">
              Paiement :{" "}
              {sale.payments?.length
                ? paymentsText(sale.payments)
                : `${paymentLabel(sale.paymentMethod)}${sale.paymentReference ? ` (${sale.paymentReference})` : ""}`}
              {sale.deliveryStatus !== "non_requise" ? ` · Livraison : ${DELIVERY_LABEL[sale.deliveryStatus] ?? sale.deliveryStatus}` : ""}
            </p>
          ) : null}
          <p className="receipt-foot">
            {receipt.notes.join(" ")} Document remis au client.
          </p>
          {receipt.footer ? <p className="receipt-footer-text">{receipt.footer}</p> : null}
        </article>
        </div>
        </div>
      </div>
    </div>
  );
}
