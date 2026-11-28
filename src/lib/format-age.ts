/** Duree lisible : "12 jours", "3 mois", "1 an et 2 mois". */
export function formatAge(days: number | null): string {
  if (days == null) return "-";
  if (days < 1) return "aujourd'hui";
  if (days < 45) return `${days} jour${days > 1 ? "s" : ""}`;
  const months = Math.floor(days / 30.44);
  if (months < 12) return `${months} mois`;
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return `${years} an${years > 1 ? "s" : ""}${rest ? ` et ${rest} mois` : ""}`;
}
