// Quelles sauvegardes automatiques garder.
//
// Stockat sauvegarde apres chaque modification : garder seulement les 30
// dernieres copies pouvait ne couvrir qu'une heure de travail. On garde donc
// aussi la derniere copie de chacun des 14 derniers jours ou la boutique a
// travaille, pour pouvoir revenir en arriere quand une erreur est vue tard.

const KEEP_RECENT = 30;
const KEEP_DAYS = 14;

/** Local calendar day of a timestamp, e.g. "2026-12-03". */
function dayOf(timeMs) {
  const d = new Date(timeMs);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Names of the dated backups to delete. Kept: the KEEP_RECENT most recent,
 * plus the newest backup of each of the KEEP_DAYS most recent days that have
 * one (days without activity, such as a closed shop, do not use up a slot).
 * @param {{ name: string, time: number }[]} files dated backups with their modification time
 * @returns {string[]}
 */
function backupsToDelete(files, keepRecent = KEEP_RECENT, keepDays = KEEP_DAYS) {
  const sorted = [...files].sort((a, b) => b.time - a.time);
  const keep = new Set(sorted.slice(0, keepRecent).map((file) => file.name));
  const days = new Set();
  for (const file of sorted) {
    const day = dayOf(file.time);
    if (days.has(day)) continue;
    if (days.size >= keepDays) break;
    // Newest first, so the first file seen for a day is that day's last backup.
    days.add(day);
    keep.add(file.name);
  }
  return sorted.filter((file) => !keep.has(file.name)).map((file) => file.name);
}

module.exports = { backupsToDelete, KEEP_RECENT, KEEP_DAYS };
