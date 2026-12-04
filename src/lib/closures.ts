import { sha256Hex } from "@/lib/chainedCsv";
import { bookTotals, localDay, type BookLine } from "@/lib/receiptsBook";
import type { DayClosure } from "@/lib/types";

/**
 * Day closures of the receipts book (optional setting "Figer les journées de
 * plus de 7 jours"). A day more than 7 days old gets a frozen record of its
 * totals, chained by SHA-256 to the one before, so that a past day can no
 * longer change silently. The 7-day delay lets a shop type in a few days late
 * the sales it wrote down on paper, at their real date.
 */

export const CLOSING_DELAY_DAYS = 7;

export const CLOSED_DAY_MESSAGE =
  "Cette journée est clôturée (plus de 7 jours). La vente est enregistrée à la date d'aujourd'hui.";

/** Starting value of the chain, so that the first closure is also protected. */
/** Seed of the receipts book fingerprint chains (closures and archive files). */
export const RECEIPTS_CHAIN_START = "STOCKAT-LIVRE-DES-RECETTES";

/** Last day that may be closed: today minus 8 days (local). */
export function closableThrough(now: Date): string {
  // Built from the calendar fields so a daylight-saving change never shifts the day.
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - CLOSING_DELAY_DAYS - 1, 12);
  return localDay(day.toISOString());
}

function lastClosedDay(closures: DayClosure[]): string {
  return closures.reduce((last, item) => (item.day > last ? item.day : last), "");
}

/**
 * Last closed day. Also takes the last closure into account: when the clock
 * went back, or when the days after the last closure had no sale, a late sale
 * must never land behind an existing closure.
 */
export function closedThrough(closures: DayClosure[], now: Date): string {
  const limit = closableThrough(now);
  const last = lastClosedDay(closures);
  return last > limit ? last : limit;
}

export function isDayClosed(day: string, closures: DayClosure[], now: Date): boolean {
  return day <= closedThrough(closures, now);
}

/** Text the fingerprint is computed from (payment keys sorted so the order never matters). */
function closureContent(item: Omit<DayClosure, "hash" | "previousHash" | "createdAt" | "id">): string {
  const payments = Object.fromEntries(Object.entries(item.byPayment).sort(([a], [b]) => a.localeCompare(b)));
  return [
    item.day,
    item.count,
    item.totalCents,
    JSON.stringify(payments),
    item.cumulativeCents,
    item.firstLine,
    item.lastLine,
  ].join(";");
}

function sortedByDay(closures: DayClosure[]): DayClosure[] {
  return [...closures].sort((a, b) => a.day.localeCompare(b.day));
}

/** The new closures to add: days after the last closure, up to `closableThrough(now)`, with at least one line. */
export async function closeDays(lines: BookLine[], closures: DayClosure[], now: Date): Promise<DayClosure[]> {
  const ordered = sortedByDay(closures);
  const previous = ordered.at(-1);
  const after = previous?.day ?? "";
  const limit = closableThrough(now);
  const byDay = new Map<string, BookLine[]>();
  for (const line of lines) {
    if (line.day <= after || line.day > limit) continue;
    byDay.set(line.day, [...(byDay.get(line.day) ?? []), line]);
  }
  let previousHash = previous?.hash ?? RECEIPTS_CHAIN_START;
  let cumulativeCents = previous?.cumulativeCents ?? 0;
  const createdAt = now.toISOString();
  const added: DayClosure[] = [];
  for (const day of [...byDay.keys()].sort()) {
    const dayLines = byDay.get(day)!;
    const totals = bookTotals(dayLines);
    cumulativeCents += totals.totalCents;
    const content = {
      day,
      count: totals.count,
      totalCents: totals.totalCents,
      byPayment: totals.byPayment,
      cumulativeCents,
      firstLine: dayLines[0].id,
      lastLine: dayLines.at(-1)!.id,
    };
    const hash = await sha256Hex(`${previousHash}\n${closureContent(content)}`);
    added.push({ id: day, ...content, hash, previousHash, createdAt });
    previousHash = hash;
  }
  return added;
}

/** First day whose closure was changed, removed from or inserted in the chain, or null when intact. */
export async function checkClosures(closures: DayClosure[]): Promise<string | null> {
  let previousHash = RECEIPTS_CHAIN_START;
  for (const item of sortedByDay(closures)) {
    const expected = await sha256Hex(`${previousHash}\n${closureContent(item)}`);
    if (item.previousHash !== previousHash || item.hash !== expected) return item.day;
    previousHash = item.hash;
  }
  return null;
}

/**
 * Date a new sale is recorded at: its own date, or now when closing is on and
 * that day is already closed. The counter is never blocked, the sale simply
 * counts today (CLOSED_DAY_MESSAGE tells the shop).
 */
export function dateForSale(isoDate: string, closingOn: boolean, closures: DayClosure[], now: Date): string {
  return closingOn && isDayClosed(localDay(isoDate), closures, now) ? now.toISOString() : isoDate;
}

/**
 * First closed day whose lines no longer match its closure (count or total),
 * else null. The fingerprints only protect the closures themselves: this also
 * catches a day changed afterwards, for instance while the setting was off.
 */
export function closureMismatch(lines: BookLine[], closures: DayClosure[]): string | null {
  const byDay = new Map<string, BookLine[]>();
  for (const line of lines) byDay.set(line.day, [...(byDay.get(line.day) ?? []), line]);
  for (const item of sortedByDay(closures)) {
    const totals = bookTotals(byDay.get(item.day) ?? []);
    if (totals.count !== item.count || totals.totalCents !== item.totalCents) return item.day;
  }
  return null;
}
