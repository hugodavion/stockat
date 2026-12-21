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

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** Pure-JS FIPS 180-4 SHA-256 fallback used when `crypto.subtle` is absent on HTTP LAN origins. */
export function sha256HexFallback(text: string): string {
  const input = new TextEncoder().encode(text);
  const bitLen = input.length * 8;
  const paddedLen = Math.ceil((input.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(input);
  padded[input.length] = 0x80;
  const view = new DataView(padded.buffer);
  const high = Math.floor(bitLen / 0x100000000);
  const low = bitLen >>> 0;
  view.setUint32(paddedLen - 8, high, false);
  view.setUint32(paddedLen - 4, low, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (n: number, b: number) => (n >>> b) | (n << (32 - b));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7].map((n) => n.toString(16).padStart(8, "0")).join("");
}

export async function sha256Hex(text: string): Promise<string> {
  if (globalThis.crypto?.subtle?.digest) {
    const bytes = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  return sha256HexFallback(text);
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
