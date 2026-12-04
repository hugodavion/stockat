import { RECEIPTS_CHAIN_START } from "@/lib/closures";
import { chainedCsv, checkChainedCsv, csvCell, csvDay, csvMoney } from "@/lib/chainedCsv";
import type { BookLine } from "@/lib/receiptsBook";
import type { DayClosure, PaymentMethod } from "@/lib/types";

/**
 * Archive of the receipts book as CSV files (open in Excel), written next to
 * the automatic backups and never deleted by Stockat: the book itself with
 * chained fingerprints, and the list of day closures with their own fingerprint.
 */

const BOOK_HEADER = ["Date", "N° de bon", "Client", "Libellé", "Montant (€)", "Règlement"];


/** Payment columns of the closures file, in a fixed order. */
const PAYMENTS: PaymentMethod[] = ["especes", "carte", "virement", "cheque", "autre", "non_renseigne"];

/** Short names; unlike the app's labels, "non renseigné" is spelled out so no cell stays blank. */
export const PAYMENT_NAME: Record<PaymentMethod, string> = {
  especes: "Espèces",
  carte: "Carte",
  virement: "Virement",
  cheque: "Chèque",
  autre: "Autre",
  non_renseigne: "Non renseigné",
};

export function receiptsBookCsv(lines: BookLine[]): Promise<string> {
  return chainedCsv(
    BOOK_HEADER,
    lines.map((line) => [
      csvDay(line.date),
      line.receiptNumber,
      line.customer,
      line.label,
      csvMoney(line.amountCents / 100),
      PAYMENT_NAME[line.payment] ?? line.payment,
    ]),
    RECEIPTS_CHAIN_START,
  );
}

/** First changed line of an archived book (1 = first after the header), or null when intact. */
export function checkReceiptsBookCsv(text: string): Promise<number | null> {
  return checkChainedCsv(text, RECEIPTS_CHAIN_START);
}

/** "AAAA-MM-JJ" as "JJ/MM/AAAA", without going through a Date (no time-zone shift). */
function dayLabel(day: string): string {
  return day.split("-").reverse().join("/");
}

/** One row per closed day; the fingerprint column is the closure's own chained hash. */
export function closuresCsv(closures: DayClosure[]): string {
  const header = ["Journée", "Ventes", "Total (€)", ...PAYMENTS.map((id) => PAYMENT_NAME[id]), "Cumul (€)", "Empreinte"];
  const rows = [...closures]
    .sort((a, b) => a.day.localeCompare(b.day))
    .map((item) =>
      [
        dayLabel(item.day),
        String(item.count),
        csvMoney(item.totalCents / 100),
        ...PAYMENTS.map((id) => csvMoney((item.byPayment[id] ?? 0) / 100)),
        csvMoney(item.cumulativeCents / 100),
        item.hash,
      ]
        .map(csvCell)
        .join(";"),
    );
  // BOM: lets Excel read the accents correctly.
  return `﻿${[header.map(csvCell).join(";"), ...rows].join("\r\n")}\r\n`;
}
