/**
 * "Ma palette": the shop picks three colours (main buttons, secondary buttons
 * and menu, background) and every other colour of the interface is derived
 * from them, so any choice stays readable.
 */

export type CustomColors = {
  /** Main buttons (Vendre, Nouvel article) and accents. */
  primary: string;
  /** Secondary buttons (Achat) and the side menu. */
  second: string;
  /** Page background. */
  paper: string;
};

/** Starting point when the palette is first opened: the default "Bordeaux et lin". */
export const DEFAULT_CUSTOM_COLORS: CustomColors = { primary: "#7b1e2b", second: "#3d4b3f", paper: "#efe7dc" };

const HEX = /^#[0-9a-f]{6}$/i;

export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX.test(value);
}

/** Valid palette or null (anything malformed in settings or an old backup is dropped). */
export function validCustomColors(value: unknown): CustomColors | null {
  if (!value || typeof value !== "object") return null;
  const { primary, second, paper } = value as Record<string, unknown>;
  if (!isHexColor(primary) || !isHexColor(second) || !isHexColor(paper)) return null;
  return { primary: primary.toLowerCase(), second: second.toLowerCase(), paper: paper.toLowerCase() };
}

type Rgb = [number, number, number];

function toRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("")}`;
}

/** Mix of two colours: t = 0 gives a, t = 1 gives b. */
export function mix(a: string, b: string, t: number): string {
  const x = toRgb(a);
  const y = toRgb(b);
  return toHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours (1 to 21). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Buttons always carry white text: a colour too light for that (a pastel, a
 * yellow) is darkened step by step until the text is readable (ratio 4.5).
 */
export function readableWithWhite(hex: string): string {
  let color = hex.toLowerCase();
  for (let i = 0; i < 20 && contrast(color, "#ffffff") < 4.5; i += 1) color = mix(color, "#000000", 0.1);
  return color;
}

/** Every CSS variable of a theme, computed from the three chosen colours. */
export function customThemeVars(colors: CustomColors): Record<string, string> {
  const paper = colors.paper.toLowerCase();
  const dark = luminance(paper) < 0.2;
  const ink = dark ? "#ece9e4" : mix(paper, "#000000", 0.86);
  const surface = dark ? mix(paper, "#ffffff", 0.07) : mix(paper, "#ffffff", 0.65);
  const primary = readableWithWhite(colors.primary);
  const second = readableWithWhite(colors.second);
  const wood = mix(colors.second.toLowerCase(), "#000000", 0.6);
  return {
    "--paper": paper,
    "--ink": ink,
    "--muted": mix(ink, paper, 0.4),
    "--line": mix(paper, ink, dark ? 0.2 : 0.13),
    "--surface": surface,
    "--terracotta": primary,
    "--terracotta-deep": dark ? mix(primary, "#ffffff", 0.15) : mix(primary, "#000000", 0.2),
    "--forest": second,
    "--forest-soft": mix(second, surface, 0.85),
    "--entry-hover": dark ? mix(second, "#ffffff", 0.15) : mix(second, "#000000", 0.2),
    "--gold": "#b08d57",
    "--alert": dark ? "#e07a72" : "#9f2b1a",
    "--alert-bg": dark ? "#3a2222" : "#f6ddd7",
    "--out-bg": dark ? "#3a2a28" : "#efcfc8",
    "--wood": wood,
    "--wood-soft": mix(wood, "#ffffff", 0.08),
    "--sidebar-text": "#f4efe8",
    "--hover": mix(paper, ink, 0.06),
    "--inset": mix(paper, surface, 0.5),
    "--thumb": mix(paper, ink, 0.09),
    "--pill": mix(paper, ink, 0.08),
    "--pill-exit": mix(primary, surface, 0.85),
    "--pill-reserve": dark ? "#3a3222" : "#f3ead4",
    "--pill-reserve-ink": dark ? "#d8b26c" : "#7a5a28",
    "--pill-sold": mix(paper, ink, 0.07),
    "--welcome-glow": mix(paper, surface, 0.5),
    "color-scheme": dark ? "dark" : "light",
  };
}
