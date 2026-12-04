/**
 * CSV files (opened in Excel) whose lines carry a chained fingerprint.
 *
 * Each line's fingerprint (SHA-256) is computed from its content and the
 * fingerprint of the line before. Changing, removing or inserting a line in the
 * file afterwards breaks the chain from that line on, which `checkChainedCsv`
 * reports. Used by the purchase register and the receipts book archives.
 */

/** One CSV cell, ";" separated as French Excel expects. */
export function csvCell(value: string | number): string {
  const text = String(value).replace(/\r?\n/g, " ");
  // Quoted when needed; a leading = + - @ is neutralised so Excel never runs it
  // as a formula. A plain negative amount ("-170,00") is left as a number.
  const safe = /^[=+\-@]/.test(text) && !/^-\d+(,\d+)?$/.test(text) ? `'${text}` : text;
  return /[";]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Euros with a decimal comma: 120 → "120,00". */
export function csvMoney(value: number): string {
  return value.toFixed(2).replace(".", ",");
}

/** Local date as JJ/MM/AAAA (the raw value when it is not a date). */
export function csvDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The rows as CSV text with an "Empreinte" column added. `chainStart` seeds the
 * chain so the first line is protected too, and so that one archive's lines
 * cannot pass as another's.
 */
export async function chainedCsv(header: string[], rows: string[][], chainStart: string): Promise<string> {
  const lines = [[...header, "Empreinte"].map(csvCell).join(";")];
  let previous = chainStart;
  for (const row of rows) {
    const content = row.map(csvCell).join(";");
    previous = await sha256Hex(`${previous}\n${content}`);
    lines.push(`${content};${previous}`);
  }
  // BOM: lets Excel read the accents correctly.
  return `﻿${lines.join("\r\n")}\r\n`;
}

/**
 * Checks the fingerprints of an archived file. Returns null when every line is
 * intact, else the number (1 = first line after the header) of the first line
 * that was changed, removed or inserted.
 */
export async function checkChainedCsv(text: string, chainStart: string): Promise<number | null> {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter(Boolean).slice(1);
  let previous = chainStart;
  for (const [index, line] of lines.entries()) {
    const cut = line.lastIndexOf(";");
    const content = line.slice(0, cut);
    const expected = await sha256Hex(`${previous}\n${content}`);
    if (line.slice(cut + 1) !== expected) return index + 1;
    previous = expected;
  }
  return null;
}
