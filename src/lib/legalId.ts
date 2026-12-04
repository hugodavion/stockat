/**
 * The shop's company number on printed documents. The SIREN (9 digits) is the
 * start of the SIRET (14 digits), so it is read from it; anything else is
 * printed as typed, so nothing a shop entered is lost.
 */

// Spaces, dots and dashes are how people group the digits ("123.456.789").
const digitsOf = (value: string) => value.replace(/[\s.-]+/g, "");
const group = (digits: string) => digits.replace(/^(\d{3})(\d{3})(\d{3})/, "$1 $2 $3");

/** "SIREN 123 456 789 · SIRET 123 456 789 00012", "SIREN 123 456 789", or "SIRET <as typed>". */
export function legalIdLine(siret: string | undefined): string {
  const typed = (siret ?? "").trim();
  if (!typed) return "";
  const digits = digitsOf(typed);
  if (/^\d{14}$/.test(digits)) return `SIREN ${group(digits.slice(0, 9))} · SIRET ${group(digits.slice(0, 9))} ${digits.slice(9)}`;
  if (/^\d{9}$/.test(digits)) return `SIREN ${group(digits)}`;
  return `SIRET ${typed}`;
}

/** Warning under the settings field; never blocks the save. */
export function legalIdWarning(siret: string): string {
  const digits = digitsOf(siret.trim());
  if (!digits || /^\d{9}$/.test(digits) || /^\d{14}$/.test(digits)) return "";
  return "Un SIRET a 14 chiffres, un SIREN 9.";
}
