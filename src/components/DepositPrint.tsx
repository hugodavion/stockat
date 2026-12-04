"use client";

import { legalIdLine } from "@/lib/legalId";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { useInventory } from "@/hooks/useInventory";
import { depositorStatement, depositSlip } from "@/lib/depositDocs";
import { formatDate, money } from "@/lib/format";

/** Which consignment document to print: a deposit slip or a depositor statement. */
export type DepositDoc = { kind: "slip"; depositId: string; partyId: string } | { kind: "statement"; partyId: string };

/**
 * Print window for the deposit slip and the depositor statement, laid out
 * like the sale receipt (same A4 sheet and print mode).
 */
export function DepositPrint({ doc, close }: { doc: DepositDoc; close: () => void }) {
  const { products, movements, parties, settings } = useInventory();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const depositor = parties.find((item) => item.id === doc.partyId);

  // Print mode: only this sheet goes to the printer.
  useEffect(() => {
    document.body.classList.add("printing-doc");
    return () => document.body.classList.remove("printing-doc");
  }, []);

  async function print(preview: boolean) {
    setBusy(true);
    setError("");
    try {
      const desktop = window.stockat;
      if (preview && desktop?.previewPrint) await desktop.previewPrint();
      else if (!preview && desktop?.printDocument) await desktop.printDocument();
      else window.print();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  const title = doc.kind === "slip" ? "Bon de dépôt-vente" : "Relevé du déposant";
  const today = new Date().toISOString();

  return (
    <div className="receipt-root print-root">
      <style>{"@media print { @page { size: A4; margin: 12mm; } }"}</style>
      <button className="modal-backdrop no-print" aria-label="Fermer" onClick={close} type="button" />
      <div className="receipt-panel print-panel" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-scroll">
          <header className="modal-head no-print">
            <div>
              <h2>{title}</h2>
              <p>Voici le document tel qu&apos;il sera imprimé.</p>
            </div>
            <div className="page-actions">
              <Button type="button" variant="secondary" onClick={close}>
                Fermer
              </Button>
              {typeof window !== "undefined" && window.stockat?.previewPrint ? (
                <Button type="button" variant="secondary" disabled={busy} onClick={() => void print(true)}>
                  Aperçu PDF
                </Button>
              ) : null}
              <Button type="button" disabled={busy} onClick={() => void print(false)}>
                Imprimer
              </Button>
            </div>
          </header>
          {error ? <p className="no-print form-error" role="alert">{error}</p> : null}
          <div className="receipt-preview">
            <article className="receipt-sheet print-sheet">
              <header className="receipt-brand">
                <strong>{settings?.businessName || "Stockat"}</strong>
                {settings?.ownerName ? <span>{settings.ownerName}</span> : null}
                {settings?.address ? <span>{settings.address}</span> : null}
                {settings?.phone ? <span>{settings.phone}</span> : null}
                {settings?.siret ? <span>{legalIdLine(settings.siret)}</span> : null}
              </header>
              <h1>{title}</h1>
              <p className="receipt-meta">{formatDate(today)}</p>
              <section className="receipt-party">
                <h2>Déposant</h2>
                <p>
                  {depositor?.name ?? ""}
                  {depositor?.address ? (
                    <>
                      <br />
                      {depositor.address}
                    </>
                  ) : null}
                  {depositor?.identity?.documentNumber ? (
                    <>
                      <br />
                      {depositor.identity.documentType} n° {depositor.identity.documentNumber}
                    </>
                  ) : null}
                </p>
              </section>
              {doc.kind === "slip" ? <SlipBody depositId={doc.depositId} /> : <StatementBody partyId={doc.partyId} />}
            </article>
          </div>
        </div>
      </div>
    </div>
  );

  function SlipBody({ depositId }: { depositId: string }) {
    const slip = depositSlip(depositId, products, depositor);
    return (
      <>
        <table className="receipt-table">
          <thead>
            <tr>
              <th>Référence</th>
              <th>Meuble</th>
              <th className="num">Prix de vente</th>
              <th>Conditions</th>
            </tr>
          </thead>
          <tbody>
            {slip.lines.map((line) => (
              <tr key={line.reference}>
                <td>{line.reference}</td>
                <td>{line.name}</td>
                <td className="num">{money(line.salePrice)}</td>
                <td>{line.terms}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>{slip.termsText}</p>
        {slip.endDate ? <p>Fin du contrat : {formatDate(slip.endDate)}. Les meubles invendus sont à reprendre par le déposant.</p> : null}
        <div className="deposit-signatures">
          <p>Le déposant</p>
          <p>La boutique</p>
        </div>
      </>
    );
  }

  function StatementBody({ partyId }: { partyId: string }) {
    const statement = depositorStatement(partyId, products, movements);
    return (
      <>
        <h3 className="deposit-doc-heading">Meubles vendus</h3>
        <table className="receipt-table">
          <thead>
            <tr>
              <th>Meuble</th>
              <th>Vendu le</th>
              <th className="num">Prix</th>
              <th className="num">Commission</th>
              <th className="num">Dû</th>
              <th>Payé le</th>
            </tr>
          </thead>
          <tbody>
            {statement.sold.map((line) => (
              <tr key={`${line.name}-${line.date}`}>
                <td>{line.name}</td>
                <td>{formatDate(line.date)}</td>
                <td className="num">{money(line.priceCents / 100)}</td>
                <td className="num">{money(line.commissionCents / 100)}</td>
                <td className="num">{money(line.owedCents / 100)}</td>
                <td>{line.paidAt ? formatDate(line.paidAt) : "à payer"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="receipt-totals">
          <div>
            <dt>Total dû</dt>
            <dd>{money(statement.owedCents / 100)}</dd>
          </div>
          <div>
            <dt>Déjà payé</dt>
            <dd>{money(statement.paidCents / 100)}</dd>
          </div>
          <div className="total">
            <dt>Reste à payer</dt>
            <dd>{money((statement.owedCents - statement.paidCents) / 100)}</dd>
          </div>
        </dl>
        {statement.inStock.length ? (
          <>
            <h3 className="deposit-doc-heading">Encore en boutique</h3>
            <ul>
              {statement.inStock.map((item) => (
                <li key={item.name}>
                  {item.name} · {money(item.salePrice)}
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </>
    );
  }
}
