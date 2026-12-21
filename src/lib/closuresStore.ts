import { CLOSED_DAY_MESSAGE, closableThrough, closeDays, isDayClosed } from "@/lib/closures";
import { db } from "@/lib/db";
import { isLanClient } from "@/lib/lanClient";
import { buildReceiptsBook, localDay } from "@/lib/receiptsBook";
import type { DayClosure } from "@/lib/types";

let lanClosuresCache: { closeDays: boolean; closures: DayClosure[] } = { closeDays: false, closures: [] };
export function setLanClosuresCache(closeDaysEnabled: boolean, closures: DayClosure[]) {
  lanClosuresCache = { closeDays: closeDaysEnabled, closures };
}

/**
 * Day closures kept in the database. Closing is optional (setting
 * "Figer les journées de plus de 7 jours", off by default): some shops need to
 * correct old sales afterwards.
 */

/**
 * What the last closing check saw: the day it closed through and the size of
 * every table the book reads. While the closing option is on, an older day can
 * no longer change without a new row (a late sale goes to today), so the same
 * signature means nothing new to close and the book is not rebuilt.
 */
let lastCheck = "";

/** Forgets the last check (after a restore or an erase, and in tests). */
export function forgetClosingCheck() {
  lastCheck = "";
}

/** Everything the receipts book and its closures are built from, read at one instant. */
export async function readBookSources() {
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
  return { sales, movements, reservations, products, closures };
}

async function bookSignature(now: Date): Promise<string> {
  const counts = await Promise.all([db.sales.count(), db.movements.count(), db.reservations.count(), db.closures.count()]);
  return [closableThrough(now), ...counts].join("|");
}

export async function closingEnabled(): Promise<boolean> {
  return (await db.settings.get("main"))?.closeDays === true;
}

/**
 * Closes, in order, every day more than 7 days old not closed yet. Called at
 * startup and after each automatic backup. Returns how many days were closed
 * (0 when the setting is off).
 */
export async function closePastDays(now = new Date()): Promise<number> {
  if (!(await closingEnabled())) {
    // While off, old sales may be edited: check everything when it comes back on.
    forgetClosingCheck();
    return 0;
  }
  const signature = await bookSignature(now);
  if (signature === lastCheck) return 0;
  const { sales, movements, reservations, products, closures } = await readBookSources();
  // Fingerprints use crypto.subtle, whose promises would commit an IndexedDB
  // transaction too early: they are computed between the read and the write.
  const added = await closeDays(buildReceiptsBook({ sales, movements, reservations, products }), closures, now);
  if (!added.length) {
    lastCheck = signature;
    return 0;
  }
  const written = await db.transaction("rw", db.closures, async () => {
    // Another call (startup and backup at the same time) may have closed these
    // days meanwhile: write only if the chain is still where it was.
    if ((await db.closures.count()) !== closures.length) return 0;
    await db.closures.bulkAdd(added);
    return added.length;
  });
  // Everything closable is closed now: remember the book as it stands.
  if (written) lastCheck = await bookSignature(now);
  return written;
}

/** The message to show when a sale dated `isoDate` will be recorded today instead, else "". */
export async function closedDayNotice(isoDate: string, now = new Date()): Promise<string> {
  if (!isoDate) return "";
  if (isLanClient()) {
    if (!lanClosuresCache.closeDays) return "";
    return isDayClosed(localDay(isoDate), lanClosuresCache.closures, now) ? CLOSED_DAY_MESSAGE : "";
  }
  if (!(await closingEnabled())) return "";
  return isDayClosed(localDay(isoDate), await db.closures.toArray(), now) ? CLOSED_DAY_MESSAGE : "";
}
