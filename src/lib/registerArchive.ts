import { chainedCsv, checkChainedCsv, csvDay, csvMoney } from "@/lib/chainedCsv";
import type { RegisterEntry } from "@/lib/purchaseRegister";

/**
 * Archive of the purchase register as a CSV file (opens in Excel), written next
 * to the automatic backups and never deleted by Stockat. Each line carries a
 * chained fingerprint (see chainedCsv.ts): a step towards the "integrity"
 * expected of an electronic register.
 */

const HEADER = [
  "N° d'ordre",
  "Date",
  "Référence",
  "Description",
  "Quantité",
  "Prix unitaire (€)",
  "Total (€)",
  "Règlement",
  "Vendeur",
  "Adresse du vendeur",
  "Pièce d'identité",
  "Naissance",
  "État",
];

/** Starting value of the chain, so that the first line is also protected. */
const CHAIN_START = "STOCKAT-REGISTRE-DES-ACHATS";

function lineValues(entry: RegisterEntry): string[] {
  return [
    String(entry.order),
    csvDay(entry.date),
    entry.reference,
    entry.description,
    String(entry.quantity),
    csvMoney(entry.unitPrice),
    csvMoney(entry.total),
    entry.payment,
    entry.sellerName,
    entry.sellerAddress,
    entry.sellerIdentity,
    entry.sellerBirth,
    entry.voided ? "Annulé" : "",
  ];
}

/** The register as CSV text (";" separated, as French Excel expects), with chained fingerprints. */
export function registerCsv(entries: RegisterEntry[]): Promise<string> {
  return chainedCsv(HEADER, entries.map(lineValues), CHAIN_START);
}

/** First changed line of an archived register (1 = first after the header), or null when intact. */
export function checkRegisterCsv(text: string): Promise<number | null> {
  return checkChainedCsv(text, CHAIN_START);
}
