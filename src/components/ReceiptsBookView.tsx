"use client";

import { legalIdLine } from "@/lib/legalId";
import { Fragment, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Button, Empty } from "@/components/ui";
import { useInventory } from "@/hooks/useInventory";
import { checkClosures, closedThrough, closureMismatch } from "@/lib/closures";
import { db } from "@/lib/db";
import { isDesktop } from "@/lib/desktop";
import { buildSimpleWorkbook, saveExcelFile } from "@/lib/excel";
import { formatDate, money } from "@/lib/format";
import { PAYMENT_NAME } from "@/lib/receiptsArchive";
import { bookTotals, buildReceiptsBook, localDay, type BookLine } from "@/lib/receiptsBook";
import type { DayClosure, PaymentMethod } from "@/lib/types";

/** The desktop bridge never appears or disappears while the page is open. */
function subscribeNothing() {
  return () => undefined;
}

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** "2026-03" → "mars 2026", "2026" → "Toute l'année 2026". */
function periodLabel(period: string): string {
  if (period.length === 4) return `Toute l'année ${period}`;
  const [year, month] = period.split("-");
  return `${MONTHS[Number(month) - 1]} ${year}`;
}

/** "AAAA-MM-JJ" → "JJ/MM/AAAA". */
function dayLabel(day: string): string {
  return day.split("-").reverse().join("/");
}

/**
 * The receipts book ("livre des recettes") tab of the revenue page: every amount
 * received, day by day, with totals per day, per period and per payment method.
 */
export function ReceiptsBookView() {
  const { sales, movements, reservations, products, settings } = useInventory();
  const [period, setPeriod] = useState(() => localDay(new Date().toISOString()).slice(0, 7));
  const [closures, setClosures] = useState<{ list: DayClosure[]; broken: string | null }>({ list: [], broken: null });
  const [printing, setPrinting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const desktop = useSyncExternalStore(subscribeNothing, isDesktop, () => false);

  const all = useMemo(
    () => buildReceiptsBook({ sales, movements, reservations, products }),
    [sales, movements, reservations, products],
  );
  // A closed day whose sales changed afterwards (setting turned off then on again).
  const changedDay = useMemo(() => closureMismatch(all, closures.list), [all, closures.list]);
  // Months that have lines, the current one included, then one "whole year" entry per year.
  const periods = useMemo(() => {
    const months = new Set([...all.map((line) => line.day.slice(0, 7)), localDay(new Date().toISOString()).slice(0, 7)]);
    const sorted = [...months].sort().reverse();
    const years = [...new Set(sorted.map((month) => month.slice(0, 4)))];
    return { months: sorted, years };
  }, [all]);
  const lines = useMemo(() => all.filter((line) => line.day.startsWith(period)), [all, period]);
  const totals = bookTotals(lines);
  const days = useMemo(() => {
    const groups = new Map<string, BookLine[]>();
    for (const line of lines) groups.set(line.day, [...(groups.get(line.day) ?? []), line]);
    return [...groups.entries()];
  }, [lines]);

  // Reloaded whenever the data changes: a closure may have been added at the last backup.
  useEffect(() => {
    let live = true;
    void db.closures.toArray().then(async (list) => {
      const broken = await checkClosures(list);
      if (live) setClosures({ list, broken });
    });
    return () => {
      live = false;
    };
  }, [all]);

  // Print mode: only the book sheet goes to the printer.
  useEffect(() => {
    if (!printing) return;
    document.body.classList.add("printing-doc");
    return () => document.body.classList.remove("printing-doc");
  }, [printing]);

  async function print(preview: boolean) {
    setPrinting(true);
    setBusy(true);
    setMessage("");
    try {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const bridge = window.stockat;
      if (preview && bridge?.previewPrint) await bridge.previewPrint();
      else if (!preview && bridge?.printDocument) await bridge.printDocument();
      else window.print();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Impression impossible.");
    } finally {
      setPrinting(false);
      setBusy(false);
    }
  }

  async function exportExcel() {
    const xml = buildSimpleWorkbook(
      "Livre des recettes",
      ["Date", "N° de bon", "Client", "Libellé", "Règlement", "Montant"],
      lines.map((line) => [
        formatDate(line.date),
        line.receiptNumber,
        line.customer,
        line.label,
        PAYMENT_NAME[line.payment],
        line.amountCents / 100,
      ]),
    );
    await saveExcelFile(xml, `livre-des-recettes-${period}.xls`);
    setMessage("Livre des recettes exporté.");
  }

  const closingOn = settings?.closeDays === true;
  const payments = (Object.entries(totals.byPayment) as [PaymentMethod, number][]).filter(([, cents]) => cents !== 0);

  return (
    <>
      <div className="toolbar no-print">
        <select aria-label="Période" value={period} onChange={(e) => setPeriod(e.target.value)}>
          {periods.months.map((month) => (
            <option key={month} value={month}>
              {periodLabel(month)}
            </option>
          ))}
          {periods.years.map((year) => (
            <option key={year} value={year}>
              {periodLabel(year)}
            </option>
          ))}
        </select>
        <span className="toolbar-count">
          {lines.length} ligne{lines.length > 1 ? "s" : ""} · {money(totals.totalCents / 100)}
        </span>
        {lines.length ? (
          <>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void exportExcel()}>
              Exporter Excel
            </Button>
            {desktop && window.stockat?.previewPrint ? (
              <Button type="button" variant="secondary" disabled={busy} onClick={() => void print(true)}>
                Aperçu PDF
              </Button>
            ) : null}
            <Button type="button" disabled={busy} onClick={() => void print(false)}>
              Imprimer
            </Button>
          </>
        ) : null}
      </div>
      {closures.broken ? (
        <p className="form-error no-print" role="alert">
          Les clôtures ont été modifiées en dehors de Stockat (journée du {dayLabel(closures.broken)}).
        </p>
      ) : null}
      {!closures.broken && changedDay ? (
        <p className="form-error no-print" role="alert">
          La journée du {dayLabel(changedDay)} a changé depuis sa clôture (vente ou acompte modifié pendant que le
          réglage « Figer les journées » était désactivé).
        </p>
      ) : null}
      {message ? <p className="toast no-print">{message}</p> : null}

      {lines.length === 0 ? (
        <Empty title="Aucune recette sur cette période" text="Chaque vente et chaque acompte encaissé apparaîtra ici." />
      ) : (
        <div className={`table-wrap register ${printing ? "print-root" : ""}`}>
          {printing ? <style>{"@media print { @page { size: A4; margin: 12mm; } }"}</style> : null}
          <div className="print-panel">
            <div className="print-sheet">
              <h2 className="register-title">
                Livre des recettes · {settings?.businessName || "Stockat"}
                {settings?.siret ? ` · ${legalIdLine(settings.siret)}` : ""} · {periodLabel(period)}
              </h2>
              <table className="ledger register-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>N° de bon</th>
                    <th>Client</th>
                    <th>Libellé</th>
                    <th>Règlement</th>
                    <th className="num">Montant</th>
                  </tr>
                </thead>
                <tbody>
                  {days.map(([day, dayLines]) => (
                    <Fragment key={day}>
                      {dayLines.map((line) => (
                        <tr key={line.id}>
                          <td>{formatDate(line.date)}</td>
                          <td>{line.receiptNumber || "-"}</td>
                          <td>{line.customer || "-"}</td>
                          <td>{line.label}</td>
                          <td>{PAYMENT_NAME[line.payment]}</td>
                          <td className="num">{money(line.amountCents / 100)}</td>
                        </tr>
                      ))}
                      <tr className="is-subtotal">
                        <td colSpan={5}>Total du {dayLabel(day)}</td>
                        <td className="num">{money(bookTotals(dayLines).totalCents / 100)}</td>
                      </tr>
                    </Fragment>
                  ))}
                </tbody>
                <tfoot>
                  {payments.map(([payment, cents]) => (
                    <tr key={payment}>
                      <td colSpan={5}>Dont {PAYMENT_NAME[payment].toLocaleLowerCase("fr")}</td>
                      <td className="num">{money(cents / 100)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td colSpan={5}>Total {periodLabel(period).replace("Toute l'année", "de l'année")}</td>
                    <td className="num">{money(totals.totalCents / 100)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}
      <p className="footnote no-print">
        {closingOn ? (
          <>
            Journées clôturées jusqu&apos;au {dayLabel(closedThrough(closures.list, new Date()))}. Les totaux de ces
            journées ne peuvent plus changer.{" "}
          </>
        ) : null}
        Tout ce que vous encaissez, dans l&apos;ordre : ventes, acomptes de réservation et annulations (en négatif, le
        jour où elles sont faites). Stockat le tient tout seul.
        {desktop ? (
          <>
            {" "}
            Une copie est enregistrée automatiquement dans Documents › Stockat › sauvegardes › recettes (fichier
            Excel), avec une empreinte qui révèle toute modification après coup.
          </>
        ) : null}
      </p>
    </>
  );
}
