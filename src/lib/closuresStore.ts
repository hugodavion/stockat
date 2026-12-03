import { CLOSED_DAY_MESSAGE, closeDays, isDayClosed } from "@/lib/closures";
import { db } from "@/lib/db";
import { buildReceiptsBook, localDay } from "@/lib/receiptsBook";

/**
 * Day closures kept in the database. Closing is optional (setting
 * "Figer les journées de plus de 7 jours", off by default): some shops need to
 * correct old sales afterwards.
 */

export async function closingEnabled(): Promise<boolean> {
  return (await db.settings.get("main"))?.closeDays === true;
}

/**
 * Closes, in order, every day more than 7 days old not closed yet. Called at
 * startup and after each automatic backup. Returns how many days were closed
 * (0 when the setting is off).
 */
export async function closePastDays(now = new Date()): Promise<number> {
  if (!(await closingEnabled())) return 0;
  const tables = [db.sales, db.movements, db.reservations, db.products, db.closures];
  const [sales, movements, reservations, products, closures] = await db.transaction("r", tables, () =>
    Promise.all([
      db.sales.toArray(),
      db.movements.toArray(),
      db.reservations.toArray(),
      db.products.toArray(),
      db.closures.toArray(),
    ]),
  );
  // Fingerprints use crypto.subtle, whose promises would commit an IndexedDB
  // transaction too early: they are computed between the read and the write.
  const added = await closeDays(buildReceiptsBook({ sales, movements, reservations, products }), closures, now);
  if (!added.length) return 0;
  return db.transaction("rw", db.closures, async () => {
    // Another call (startup and backup at the same time) may have closed these
    // days meanwhile: write only if the chain is still where it was.
    if ((await db.closures.count()) !== closures.length) return 0;
    await db.closures.bulkAdd(added);
    return added.length;
  });
}

/** The message to show when a sale dated `isoDate` will be recorded today instead, else "". */
export async function closedDayNotice(isoDate: string, now = new Date()): Promise<string> {
  if (!isoDate || !(await closingEnabled())) return "";
  return isDayClosed(localDay(isoDate), await db.closures.toArray(), now) ? CLOSED_DAY_MESSAGE : "";
}
