import type { Settings, ThemeId } from "@/lib/types";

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
  const merged = {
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
  };
  return merged;
}
