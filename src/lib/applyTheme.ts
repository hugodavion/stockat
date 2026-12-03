import { customThemeVars, DEFAULT_CUSTOM_COLORS, validCustomColors, type CustomColors } from "@/lib/customTheme";
import type { ThemeId } from "@/lib/types";

/** CSS variables set inline for "Ma palette", removed again for the other themes. */
const CUSTOM_KEYS = Object.keys(customThemeVars(DEFAULT_CUSTOM_COLORS));

let unfreezeTimer: ReturnType<typeof setTimeout> | undefined;
/** Number of theme choices made on screen and not yet saved. */
let localChoices = 0;

/**
 * Brackets the save of a theme picked on screen. Meanwhile the saved settings
 * may still hold an older choice (saves finish one after the other): they must
 * not repaint the page with it, or quick clicks would flash old colours.
 */
export function beginLocalThemeChoice() {
  localChoices += 1;
}

export function endLocalThemeChoice() {
  localChoices = Math.max(0, localChoices - 1);
}

/** Theme coming from the saved settings: ignored while a choice made on screen is being saved. */
export function applySavedTheme(theme: ThemeId, customColors?: CustomColors | null) {
  if (localChoices > 0) return;
  applyTheme(theme, customColors);
}

/**
 * Applies a colour theme to the page at once.
 * While the colours change, CSS transitions are switched off: otherwise the
 * buttons (which animate their background) lagged behind the rest of the page
 * and showed a flash of the old colour, very visible when clicking quickly.
 */
export function applyTheme(theme: ThemeId, customColors?: CustomColors | null, root: HTMLElement = document.documentElement) {
  root.classList.add("theme-switching");
  root.dataset.theme = theme;
  const colors = theme === "perso" ? validCustomColors(customColors) ?? DEFAULT_CUSTOM_COLORS : null;
  if (colors) {
    for (const [name, value] of Object.entries(customThemeVars(colors))) root.style.setProperty(name, value);
  } else {
    for (const name of CUSTOM_KEYS) root.style.removeProperty(name);
  }
  // Transitions come back once the new colours are painted (two frames is enough; a timer also works in tests).
  if (unfreezeTimer) clearTimeout(unfreezeTimer);
  unfreezeTimer = setTimeout(() => root.classList.remove("theme-switching"), 120);
}
