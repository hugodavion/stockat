"use client";

import { useEffect, useRef, useState } from "react";
import { saveSettings } from "@/lib/db";
import { THEMES } from "@/lib/settings";
import { applyTheme, beginLocalThemeChoice, endLocalThemeChoice } from "@/lib/applyTheme";
import { DEFAULT_CUSTOM_COLORS, validCustomColors, type CustomColors } from "@/lib/customTheme";
import type { Settings, ThemeId } from "@/lib/types";

const PALETTE_FIELDS: { key: keyof CustomColors; label: string }[] = [
  { key: "primary", label: "Boutons principaux (Vendre)" },
  { key: "second", label: "Boutons secondaires et menu" },
  { key: "paper", label: "Fond de l’écran" },
];

/**
 * Colour themes. The page changes colour at once on click (applyTheme), then the
 * choice is saved in the background: no card is disabled while saving, so quick
 * clicks no longer make the cards flash, and saves run one after the other so
 * the last click always wins.
 */
export function ThemeForm({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const [theme, setTheme] = useState<ThemeId>(settings.theme);
  const savedColors = validCustomColors(settings.customColors);
  const [colors, setColors] = useState<CustomColors>(savedColors ?? DEFAULT_CUSTOM_COLORS);
  const [error, setError] = useState("");
  const queue = useRef<Promise<void>>(Promise.resolve());
  const colorTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(colorTimer.current), []);

  function save(patch: Partial<Settings>) {
    beginLocalThemeChoice();
    queue.current = queue.current.then(async () => {
      try {
        await saveSettings(patch);
        setError("");
        onSaved();
      } catch {
        setError("Impossible d’enregistrer ce thème.");
      } finally {
        endLocalThemeChoice();
      }
    });
  }

  function selectTheme(next: ThemeId) {
    setTheme(next);
    applyTheme(next, colors);
    // The palette is stored the first time "Ma palette" is chosen, so it exists in backups.
    save(next === "perso" && !savedColors ? { theme: next, customColors: colors } : { theme: next });
  }

  function changeColor(key: keyof CustomColors, value: string) {
    const next = { ...colors, [key]: value };
    setColors(next);
    applyTheme("perso", next);
    // The colour picker fires on every move of the mouse: save once it settles.
    window.clearTimeout(colorTimer.current);
    colorTimer.current = window.setTimeout(() => save({ theme: "perso", customColors: next }), 400);
  }

  const persoSelected = theme === "perso";

  return (
    <div className="theme-grid padded" role="radiogroup" aria-label="Thème de couleurs">
      {THEMES.map((item) => (
        <button
          key={item.id}
          type="button"
          className={`theme-choice theme-${item.id} ${theme === item.id ? "selected" : ""}`}
          role="radio"
          aria-checked={theme === item.id}
          onClick={() => selectTheme(item.id)}
        >
          <span className="theme-swatches" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <strong>{item.label}</strong>
          <small>{item.description}</small>
        </button>
      ))}
      <button
        type="button"
        className={`theme-choice theme-perso ${savedColors || persoSelected ? "" : "empty"} ${persoSelected ? "selected" : ""}`}
        role="radio"
        aria-checked={persoSelected}
        onClick={() => selectTheme("perso")}
      >
        <span className="theme-swatches" aria-hidden="true">
          {savedColors || persoSelected ? (
            <>
              <i style={{ background: colors.primary }} />
              <i style={{ background: colors.second }} />
              <i style={{ background: colors.paper }} />
            </>
          ) : (
            <span className="theme-perso-plus">+</span>
          )}
        </span>
        <strong>Ma palette</strong>
        <small>{savedColors ? "Vos propres couleurs" : "Créer ma palette de couleurs"}</small>
      </button>
      {persoSelected ? (
        <div className="palette-editor">
          {PALETTE_FIELDS.map((field) => (
            <label key={field.key}>
              <input type="color" value={colors[field.key]} onChange={(event) => changeColor(field.key, event.target.value)} />
              {field.label}
            </label>
          ))}
          <small>Cliquez sur un rond pour choisir la couleur. Si une couleur est trop claire pour y lire du texte blanc, Stockat la fonce un peu.</small>
        </div>
      ) : null}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
    </div>
  );
}
