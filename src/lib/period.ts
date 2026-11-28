export type Period = "tout" | "jour" | "semaine" | "mois" | "mois-dernier" | "annee" | "libre";

/** La date tombe-t-elle dans la periode choisie (heure locale) ? */
export function inPeriod(iso: string, period: Period, from: string, to: string, now = new Date()): boolean {
  if (period === "tout") return true;
  const date = new Date(iso);
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (period === "jour") return startOfDay(date).getTime() === startOfDay(now).getTime();
  if (period === "semaine") return date.getTime() >= startOfDay(now).getTime() - 6 * 86_400_000;
  if (period === "mois") return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
  if (period === "mois-dernier") {
    const last = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    return date.getFullYear() === last.getFullYear() && date.getMonth() === last.getMonth();
  }
  if (period === "annee") return date.getFullYear() === now.getFullYear();
  const day = startOfDay(date).getTime();
  if (from && day < new Date(`${from}T00:00:00`).getTime()) return false;
  if (to && day > new Date(`${to}T00:00:00`).getTime()) return false;
  return true;
}
