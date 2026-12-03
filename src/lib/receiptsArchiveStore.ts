import { db } from "@/lib/db";
import { closuresCsv, receiptsBookCsv } from "@/lib/receiptsArchive";
import { buildReceiptsBook } from "@/lib/receiptsBook";

type Reason = "courant" | "avant-effacement" | "avant-restauration";

/** Last archive written in this session: the files are only rewritten when the book changed. */
let lastWritten = "";

/**
 * Writes the receipts book archive on the desktop app (see receipts:archive in
 * electron/main.cjs). "courant" is called after each automatic backup; the two
 * other reasons right before an erase or a restore, so the book as it was is
 * kept on disk even if the shop then empties Stockat.
 */
export async function archiveReceipts(reason: Reason): Promise<void> {
  const desktop = typeof window === "undefined" ? undefined : window.stockat;
  if (!desktop?.archiveReceipts) return;
  const [sales, movements, reservations, products, closures] = await Promise.all([
    db.sales.toArray(),
    db.movements.toArray(),
    db.reservations.toArray(),
    db.products.toArray(),
    db.closures.toArray(),
  ]);
  const lines = buildReceiptsBook({ sales, movements, reservations, products });
  // Nothing received yet: no empty file.
  if (!lines.length) return;
  const book = await receiptsBookCsv(lines);
  const days = closuresCsv(closures);
  if (reason === "courant" && book + days === lastWritten) return;
  await desktop.archiveReceipts(book, days, reason);
  lastWritten = book + days;
}
