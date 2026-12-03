import { db } from "@/lib/db";
import { buildRegister } from "@/lib/purchaseRegister";
import { registerCsv } from "@/lib/registerArchive";

type Reason = "courant" | "avant-effacement" | "avant-restauration";

/** Last archive written in this session: the file is only rewritten when the register changed. */
let lastWritten = "";

/**
 * Writes the purchase register archive on the desktop app (see register:archive
 * in electron/main.cjs). "courant" is called after each automatic backup; the
 * two other reasons right before an erase or a restore, so the register as it
 * was is kept on disk even if the shop then empties Stockat.
 */
export async function archiveRegister(reason: Reason): Promise<void> {
  const desktop = typeof window === "undefined" ? undefined : window.stockat;
  if (!desktop?.archiveRegister) return;
  const [movements, products, parties, settings] = await Promise.all([
    db.movements.toArray(),
    db.products.toArray(),
    db.parties.toArray(),
    db.settings.get("main"),
  ]);
  const entries = buildRegister(movements, products, parties, settings?.customFields ?? []);
  // Nothing to keep yet (no purchase recorded): no empty file.
  if (!entries.length) return;
  const csv = await registerCsv(entries);
  if (reason === "courant" && csv === lastWritten) return;
  await desktop.archiveRegister(csv, reason);
  lastWritten = csv;
}
