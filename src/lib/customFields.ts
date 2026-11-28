import type { CustomField } from "@/lib/types";

export const MAX_CUSTOM_FIELDS = 20;
const MAX_LABEL = 40;
const MAX_VALUE = 200;

/** Nettoie la liste des champs personnalises (reglages ou sauvegarde importee). */
export function normalizeCustomFields(value: unknown): CustomField[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const out: CustomField[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Partial<CustomField>;
    const id = typeof item.id === "string" ? item.id.slice(0, 80) : "";
    const label = typeof item.label === "string" ? item.label.replace(/\s+/g, " ").trim().slice(0, MAX_LABEL) : "";
    if (!id || !label || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, label, onLabel: item.onLabel === true });
    if (out.length >= MAX_CUSTOM_FIELDS) break;
  }
  return out;
}

/** Garde uniquement les valeurs non vides des champs connus. */
export function cleanExtra(extra: Record<string, string> | undefined, fields: CustomField[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const field of fields) {
    const value = (extra?.[field.id] ?? "").trim().slice(0, MAX_VALUE);
    if (value) out[field.id] = value;
  }
  // Conserve aussi les valeurs de champs retires des reglages : rien n'est perdu
  // si le champ est recree plus tard.
  for (const [key, value] of Object.entries(extra ?? {})) {
    if (!(key in out) && !fields.some((field) => field.id === key) && typeof value === "string" && value.trim()) {
      out[key] = value.trim().slice(0, MAX_VALUE);
    }
  }
  return out;
}

/** Libelles "Champ : valeur" a afficher pour un article. */
export function extraEntries(
  extra: Record<string, string> | undefined,
  fields: CustomField[],
  filter: (field: CustomField) => boolean = () => true,
): { label: string; value: string }[] {
  return fields
    .filter(filter)
    .map((field) => ({ label: field.label, value: extra?.[field.id]?.trim() ?? "" }))
    .filter((item) => item.value);
}
