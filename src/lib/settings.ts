import { normalizeCategories } from "@/lib/categories";
import { normalizeCustomFields } from "@/lib/customFields";
import type { MarginMode, Settings, ThemeId } from "@/lib/types";

const MARGIN_MODE_IDS = new Set<MarginMode>(["ttc", "ht", "tva-marge"]);

function validDormantDays(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 7 && n <= 3650 ? n : undefined;
}

export const THEMES: { id: ThemeId; label: string; description: string }[] = [
  { id: "terre", label: "Terre cuite", description: "Chaleureux et artisanal" },
  { id: "ocean", label: "Océan", description: "Bleu calme et lumineux" },
  { id: "foret", label: "Forêt", description: "Vert naturel et sobre" },
  { id: "prune", label: "Prune", description: "Élégant et chaleureux" },
  { id: "nuit", label: "Nuit", description: "Sombre, pour travailler le soir" },
  { id: "contraste", label: "Contraste élevé", description: "Lisibilité maximale" },
];

const THEME_IDS = new Set<ThemeId>(THEMES.map((theme) => theme.id));

export const SETTINGS_DEFAULTS: Settings = {
  id: "main",
  businessName: "",
  ownerName: "",
  address: "",
  phone: "",
  siret: "",
  theme: "terre",
  vatRate: 20,
  pricesAreTtc: 1,
  exampleLoaded: 0,
  onboarded: 0,
};

export function withSettings(
  partial: Partial<Settings> = {},
  current?: Partial<Settings> | null,
): Settings {
  const merged: Settings = {
    ...SETTINGS_DEFAULTS,
    ...current,
    ...partial,
    id: "main" as const,
    theme: THEME_IDS.has((partial.theme ?? current?.theme) as ThemeId)
      ? ((partial.theme ?? current?.theme) as ThemeId)
      : "terre",
    vatRate: Number.isFinite(Number(partial.vatRate ?? current?.vatRate ?? SETTINGS_DEFAULTS.vatRate))
      ? Number(partial.vatRate ?? current?.vatRate ?? SETTINGS_DEFAULTS.vatRate)
      : 20,
    pricesAreTtc: ((partial.pricesAreTtc ?? current?.pricesAreTtc ?? 1) === 0 ? 0 : 1) as 0 | 1,
    exampleLoaded: ((partial.exampleLoaded ?? current?.exampleLoaded ?? 0) === 1 ? 1 : 0) as 0 | 1,
    onboarded: ((partial.onboarded ?? current?.onboarded ?? 0) === 1 ? 1 : 0) as 0 | 1,
    categories: normalizeCategories(partial.categories ?? current?.categories),
    marginMode: MARGIN_MODE_IDS.has((partial.marginMode ?? current?.marginMode) as MarginMode)
      ? ((partial.marginMode ?? current?.marginMode) as MarginMode)
      : undefined,
    customFields: normalizeCustomFields(partial.customFields ?? current?.customFields),
    dormantDays: validDormantDays(partial.dormantDays ?? current?.dormantDays),
  };
  if (!merged.categories) delete merged.categories;
  if (!merged.marginMode) delete merged.marginMode;
  if (!merged.customFields) delete merged.customFields;
  if (!merged.dormantDays) delete merged.dormantDays;
  return merged;
}
