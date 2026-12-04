"use client";

import { useState } from "react";
import { Field } from "@/components/ui";
import { loadLabelOptions, sanitizeLabelOptions, SHEET_PRESETS, storeLabelOptions, type LabelOptions, type SheetPresetId } from "@/lib/labels";

/** Default label paper and content, used each time the label window opens. */
export function LabelDefaultsForm({ onMessage }: { onMessage: (message: string) => void }) {
  const [options, setOptions] = useState<LabelOptions>(loadLabelOptions);
  function patch(next: Partial<LabelOptions>) {
    const merged = sanitizeLabelOptions({ ...options, ...next });
    setOptions(merged);
    storeLabelOptions(merged);
    onMessage("Réglage des étiquettes enregistré.");
  }
  return (
    <div className="form-stack padded">
      <div className="two-col">
        <Field label="Papier">
          <select value={options.mode} onChange={(e) => patch({ mode: e.target.value === "rouleau" ? "rouleau" : "planche" })}>
            <option value="planche">Feuille A4 d&apos;étiquettes</option>
            <option value="rouleau">Rouleau (imprimante d&apos;étiquettes)</option>
          </select>
        </Field>
        {options.mode === "planche" ? (
          <Field label="Taille des étiquettes">
            <select value={options.preset} onChange={(e) => patch({ preset: e.target.value as SheetPresetId })}>
              {SHEET_PRESETS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <div className="two-col">
            <Field label="Largeur (mm)">
              <input type="number" min={15} max={200} value={options.rollWidth} onChange={(e) => patch({ rollWidth: Number(e.target.value) })} />
            </Field>
            <Field label="Hauteur (mm)">
              <input type="number" min={10} max={200} value={options.rollHeight} onChange={(e) => patch({ rollHeight: Number(e.target.value) })} />
            </Field>
          </div>
        )}
      </div>
      <div className="check-grid">
        {(
          [
            ["showShop", "Nom ou logo de la boutique"],
            ["showDetails", "Matière, époque, style"],
            ["showDimensions", "Dimensions"],
            ["showDescription", "Description"],
            ["showPrice", "Prix (TTC)"],
            ["showReference", "Référence"],
            ["showFrame", "Cadre décoratif"],
            ["showBarcode", "Code-barres (avec une douchette)"],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="check-row">
            <input type="checkbox" checked={options[key]} onChange={(e) => patch({ [key]: e.target.checked })} />
            <span>{label}</span>
          </label>
        ))}
      </div>
      <p className="autosave-hint">Ces choix sont repris à chaque impression ; vous pouvez toujours les changer au moment d&apos;imprimer.</p>
    </div>
  );
}
