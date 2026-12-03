import type { RegisterEntry } from "@/lib/purchaseRegister";

/**
 * Archive of the purchase register as a CSV file (opens in Excel), written next
 * to the automatic backups and never deleted by Stockat.
 *
 * Each line carries a fingerprint (SHA-256) computed from its content and the
 * fingerprint of the line before. Changing, removing or inserting a line in the
 * file afterwards breaks the chain from that line on, which `checkRegisterCsv`
 * reports: a step towards the "integrity" expected of an electronic register.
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
  "Empreinte",
];

/** Starting value of the chain, so that the first line is also protected. */
const CHAIN_START = "STOCKAT-REGISTRE-DES-ACHATS";

function cell(value: string | number): string {
  const text = String(value).replace(/\r?\n/g, " ");
  // Quoted when needed; a leading = + - @ is neutralised so Excel never runs it as a formula.
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[";]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function money(value: number): string {
  return value.toFixed(2).replace(".", ",");
}

function day(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

async function sha256(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function lineCells(entry: RegisterEntry): string[] {
  return [
    String(entry.order),
    day(entry.date),
    entry.reference,
    entry.description,
    String(entry.quantity),
    money(entry.unitPrice),
    money(entry.total),
    entry.payment,
    entry.sellerName,
    entry.sellerAddress,
    entry.sellerIdentity,
    entry.sellerBirth,
    entry.voided ? "Annulé" : "",
  ].map(cell);
}

/** The register as CSV text (";" separated, as French Excel expects), with chained fingerprints. */
export async function registerCsv(entries: RegisterEntry[]): Promise<string> {
  const lines = [HEADER.map(cell).join(";")];
  let previous = CHAIN_START;
  for (const entry of entries) {
    const content = lineCells(entry).join(";");
    previous = await sha256(`${previous}\n${content}`);
    lines.push(`${content};${previous}`);
  }
  // BOM: lets Excel read the accents correctly.
  return `﻿${lines.join("\r\n")}\r\n`;
}

/**
 * Checks the fingerprints of an archived register. Returns null when every line
 * is intact, else the number (1 = first line after the header) of the first
 * line that was changed, removed or inserted.
 */
export async function checkRegisterCsv(text: string): Promise<number | null> {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter(Boolean).slice(1);
  let previous = CHAIN_START;
  for (const [index, line] of lines.entries()) {
    const cut = line.lastIndexOf(";");
    const content = line.slice(0, cut);
    const expected = await sha256(`${previous}\n${content}`);
    if (line.slice(cut + 1) !== expected) return index + 1;
    previous = expected;
  }
  return null;
}
