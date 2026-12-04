import { formatDate } from "@/lib/format";

/**
 * Weekly reminder to copy the data onto a USB key or an external disk. The
 * automatic backups stay on the computer: a theft, a fire or a dead disk would
 * take them too. The copy itself is done by the desktop app (externalDrives.cjs).
 */

export const EXTERNAL_COPY_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export type ExternalCopyState = {
  /** Last successful copy on an external drive (ISO), null if never. */
  lastAt: string | null;
  /** "Plus tard" pressed: no reminder before this moment (ISO). */
  snoozedUntil: string | null;
};

/** Milliseconds of an ISO date, or null when it is missing or unreadable. */
const timeOf = (iso: string | null) => {
  const time = iso ? new Date(iso).getTime() : NaN;
  return Number.isFinite(time) ? time : null;
};

/** Whether to show the reminder now. A shop with no data yet has nothing to copy. */
export function externalCopyDue(state: ExternalCopyState, hasData: boolean, now: Date): boolean {
  if (!hasData) return false;
  const snoozed = timeOf(state.snoozedUntil);
  if (snoozed !== null && snoozed > now.getTime()) return false;
  const last = timeOf(state.lastAt);
  return last === null || now.getTime() - last >= EXTERNAL_COPY_DAYS * DAY_MS;
}

/** "Plus tard": next reminder at the first opening tomorrow (local midnight). */
export function snoozeUntil(now: Date): string {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toISOString();
}

/** Line shown in Réglages › Sauvegardes. */
export function lastExternalCopyText(lastAt: string | null): string {
  return lastAt ? `Dernière copie sur clé USB : le ${formatDate(lastAt)}.` : "Aucune copie sur clé USB pour l’instant.";
}
