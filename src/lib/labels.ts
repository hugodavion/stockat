import { money } from "@/lib/format";
import type { Product, ProductRow } from "@/lib/types";

/** Planches A4 courantes (format Avery / Herma / Agipa equivalents), plus grandes etiquettes "vitrine". */
export const SHEET_PRESETS = [
  { id: "a4-2x2", label: "A4 · 4 grandes étiquettes (105 × 148 mm)", cols: 2, rows: 2, width: 105, height: 148.5 },
  { id: "a4-2x4", label: "A4 · 8 étiquettes (99,1 × 67,7 mm)", cols: 2, rows: 4, width: 99.1, height: 67.7 },
  { id: "a4-2x7", label: "A4 · 14 étiquettes (99,1 × 38,1 mm)", cols: 2, rows: 7, width: 99.1, height: 38.1 },
  { id: "a4-3x7", label: "A4 · 21 étiquettes (63,5 × 38,1 mm)", cols: 3, rows: 7, width: 63.5, height: 38.1 },
  { id: "a4-3x8", label: "A4 · 24 étiquettes (70 × 37 mm)", cols: 3, rows: 8, width: 70, height: 37 },
] as const;

export type SheetPresetId = (typeof SHEET_PRESETS)[number]["id"];

export type LabelOptions = {
  mode: "planche" | "rouleau";
  preset: SheetPresetId;
  /** Format d'une etiquette en rouleau (imprimante d'etiquettes), en mm. */
  rollWidth: number;
  rollHeight: number;
  /** Etiquettes deja utilisees sur la premiere planche. */
  skip: number;
  copies: "une" | "stock";
  showShop: boolean;
  showDetails: boolean;
  showDimensions: boolean;
  showDescription: boolean;
  showReference: boolean;
  showPrice: boolean;
  /** Cadre fin autour de l'etiquette (plus joli sur un meuble). */
  showFrame: boolean;
  /** Code-barres de la reference : seulement utile avec une douchette. */
  showBarcode: boolean;
};

export const LABEL_DEFAULTS: LabelOptions = {
  mode: "planche",
  preset: "a4-2x4",
  rollWidth: 62,
  rollHeight: 29,
  skip: 0,
  copies: "une",
  showShop: true,
  showDetails: true,
  showDimensions: true,
  showDescription: false,
  showReference: true,
  showPrice: true,
  showFrame: true,
  showBarcode: false,
};

const STORAGE_KEY = "stockat.etiquettes.v2";
const A4 = { width: 210, height: 297 };

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
}

export function sheetPreset(id: SheetPresetId) {
  return SHEET_PRESETS.find((item) => item.id === id) ?? SHEET_PRESETS[1];
}

export function sanitizeLabelOptions(raw: Partial<LabelOptions> | null | undefined): LabelOptions {
  const value = { ...LABEL_DEFAULTS, ...(raw ?? {}) };
  const preset = SHEET_PRESETS.some((item) => item.id === value.preset) ? value.preset : LABEL_DEFAULTS.preset;
  const sheet = sheetPreset(preset);
  const flag = (key: keyof LabelOptions) => value[key] === true;
  return {
    mode: value.mode === "rouleau" ? "rouleau" : "planche",
    preset,
    rollWidth: clampNumber(value.rollWidth, 15, 200, LABEL_DEFAULTS.rollWidth),
    rollHeight: clampNumber(value.rollHeight, 10, 200, LABEL_DEFAULTS.rollHeight),
    skip: Math.round(clampNumber(value.skip, 0, sheet.cols * sheet.rows - 1, 0)),
    copies: value.copies === "stock" ? "stock" : "une",
    showShop: flag("showShop"),
    showDetails: flag("showDetails"),
    showDimensions: flag("showDimensions"),
    showDescription: flag("showDescription"),
    showReference: flag("showReference"),
    showPrice: flag("showPrice"),
    showFrame: flag("showFrame"),
    showBarcode: flag("showBarcode"),
  };
}

export function loadLabelOptions(): LabelOptions {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return sanitizeLabelOptions(raw ? (JSON.parse(raw) as Partial<LabelOptions>) : null);
  } catch {
    return LABEL_DEFAULTS;
  }
}

export function storeLabelOptions(options: LabelOptions) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(options));
  } catch {
    // Stockage indisponible : les reglages ne seront simplement pas retenus.
  }
}

/** Repete chaque article selon le mode de copies choisi. */
export function expandLabels<T extends { available: number }>(rows: T[], copies: LabelOptions["copies"]): T[] {
  const out: T[] = [];
  for (const row of rows) {
    const count = copies === "stock" ? Math.max(Math.floor(row.available), 1) : 1;
    for (let i = 0; i < count; i += 1) out.push(row);
  }
  return out;
}

export type LabelPage<T> = { slots: (T | null)[] };

/**
 * Decoupe les etiquettes en pages imprimables.
 * Planche : `cols * rows` emplacements par page A4, les `skip` premiers laisses vides.
 * Rouleau : une etiquette par page, au format de l'etiquette.
 */
export function paginateLabels<T>(labels: T[], options: LabelOptions): LabelPage<T>[] {
  if (options.mode === "rouleau") return labels.map((item) => ({ slots: [item] }));
  const sheet = sheetPreset(options.preset);
  const perPage = sheet.cols * sheet.rows;
  const slots: (T | null)[] = [...Array<null>(options.skip).fill(null), ...labels];
  const pages: LabelPage<T>[] = [];
  for (let start = 0; start < slots.length; start += perPage) {
    const page = slots.slice(start, start + perPage);
    while (page.length < perPage) page.push(null);
    pages.push({ slots: page });
  }
  return pages;
}

/** Dimensions physiques (mm) d'une page et marges pour centrer la grille. */
export function pageGeometry(options: LabelOptions) {
  if (options.mode === "rouleau") {
    return {
      pageWidth: options.rollWidth,
      pageHeight: options.rollHeight,
      cols: 1,
      rows: 1,
      labelWidth: options.rollWidth,
      labelHeight: options.rollHeight,
      marginTop: 0,
      marginLeft: 0,
    };
  }
  const sheet = sheetPreset(options.preset);
  return {
    pageWidth: A4.width,
    pageHeight: A4.height,
    cols: sheet.cols,
    rows: sheet.rows,
    labelWidth: sheet.width,
    labelHeight: sheet.height,
    marginTop: Math.max((A4.height - sheet.rows * sheet.height) / 2, 0),
    marginLeft: Math.max((A4.width - sheet.cols * sheet.width) / 2, 0),
  };
}

/** "Chêne · 1950 · Vintage" */
export function detailsOf(product: Pick<Product, "material" | "era" | "style">): string {
  return [product.material, product.era, product.style].filter(Boolean).join(" · ");
}

/** "L 80 cm · H 90 cm · P 40 cm" (et longueur / diametre si renseignes). */
export function dimensionsOf(
  product: Pick<Product, "widthCm" | "heightCm" | "depthCm" | "lengthCm" | "diameterCm">,
): string {
  return [
    product.widthCm && `L ${product.widthCm} cm`,
    product.heightCm && `H ${product.heightCm} cm`,
    product.depthCm && `P ${product.depthCm} cm`,
    product.lengthCm && `Long. ${product.lengthCm} cm`,
    product.diameterCm && `Ø ${product.diameterCm} cm`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Prix d'etiquette : "1 250 €" pour un montant rond, "89,90 €" sinon. */
export function tagPrice(value: number): string {
  // L'espace fine des milliers (U+202F) n'existe pas dans la police serif des
  // etiquettes : on la remplace par une espace insecable classique.
  const text = money(value).replace(/ /g, " ");
  return Number.isInteger(Math.round(value * 100) / 100) ? text.replace(/[,.]00(?=\s*€)/, "") : text;
}

export type LabelRow = ProductRow;
