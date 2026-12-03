import { normalizeCategories } from "@/lib/categories";
import { normalizeCustomFields } from "@/lib/customFields";
import { validCustomColors } from "@/lib/customTheme";
import type { MarginMode, Settings, TextSize, ThemeId } from "@/lib/types";

const MARGIN_MODE_IDS = new Set<MarginMode>(["ttc", "ht", "tva-marge"]);
const TEXT_SIZES = new Set<TextSize>(["normal", "grand", "tres-grand"]);
const MAX_LOGO_LENGTH = 1_500_000;

const flag = (value: unknown) => value === true;

function cleanText(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
}

/** Only small image data URLs are kept (the logo is compressed before saving). */
function validLogo(value: unknown): string | undefined {
  return typeof value === "string" &&
    value.length <= MAX_LOGO_LENGTH &&
    /^data:image\/(png|jpeg|webp);base64,/i.test(value)
    ? value
    : undefined;
}

function validDormantDays(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 7 && n <= 3650 ? n : undefined;
}

export const THEMES: { id: ThemeId; label: string; description: string }[] = [
  { id: "terre", label: "Bordeaux et lin", description: "Chaleureux et artisanal" },
  { id: "ocean", label: "Bleu ardoise et sable", description: "Calme et élégant" },
  { id: "prune", label: "Prune", description: "Raffiné et chaleureux" },
  { id: "noel", label: "Noël", description: "Rouge, vert sapin et doré" },
  { id: "nuit", label: "Nuit", description: "Sombre, pour travailler le soir" },
  { id: "contraste", label: "Contraste élevé", description: "Lisibilité maximale" },
];

// "perso" is not in THEMES: its card is drawn apart, with its colour pickers.
const THEME_IDS = new Set<ThemeId>([...THEMES.map((theme) => theme.id), "perso"]);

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
    vatExempt: flag(partial.vatExempt ?? current?.vatExempt),
    vatMarginScheme: flag(partial.vatMarginScheme ?? current?.vatMarginScheme),
    closeDays: flag(partial.closeDays ?? current?.closeDays),
    consignment: flag(partial.consignment ?? current?.consignment),
    receiptFooter: cleanText(partial.receiptFooter ?? current?.receiptFooter, 600),
    shopLogo: validLogo(partial.shopLogo !== undefined ? partial.shopLogo : current?.shopLogo),
    logoOnLabels: flag(partial.logoOnLabels ?? current?.logoOnLabels),
    hidePurchasePrices: flag(partial.hidePurchasePrices ?? current?.hidePurchasePrices),
    textSize: TEXT_SIZES.has((partial.textSize ?? current?.textSize) as TextSize)
      ? ((partial.textSize ?? current?.textSize) as TextSize)
      : undefined,
    customColors:
      validCustomColors(partial.customColors !== undefined ? partial.customColors : current?.customColors) ?? undefined,
  };
  // Optional settings are left out rather than stored empty, so old backups stay identical.
  for (const key of ["vatExempt", "vatMarginScheme", "closeDays", "consignment", "receiptFooter", "shopLogo", "logoOnLabels", "hidePurchasePrices", "textSize", "customColors"] as const) {
    if (!merged[key]) delete merged[key];
  }
  if (!merged.categories) delete merged.categories;
  if (!merged.marginMode) delete merged.marginMode;
  if (!merged.customFields) delete merged.customFields;
  if (!merged.dormantDays) delete merged.dormantDays;
  return merged;
}
