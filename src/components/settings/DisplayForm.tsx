"use client";

import { useState } from "react";
import { saveSettings } from "@/lib/db";
import { isLanClient } from "@/lib/lanClient";
import { TEXT_SIZES } from "@/lib/textSize";
import type { Settings, TextSize } from "@/lib/types";

/** Text size and shop mode, saved as soon as they are changed (like the colour theme). */
export function DisplayForm({ settings, onMessage }: { settings: Settings; onMessage: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  async function save(partial: Partial<Settings>, message: string) {
    setBusy(true);
    try {
      await saveSettings(partial);
      onMessage(message);
    } catch {
      onMessage("Impossible d’enregistrer ce réglage.");
    } finally {
      setBusy(false);
    }
  }
  const current = settings.textSize ?? "normal";
  return (
    <div className="form-stack padded">
      <div className="field">
        <span className="field-label">Taille du texte</span>
        <div className="segmented text-size-choice" role="radiogroup" aria-label="Taille du texte">
          {TEXT_SIZES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={current === item.id}
              className={current === item.id ? "on" : ""}
              disabled={busy}
              style={{ fontSize: `${item.factor}em` }}
              onClick={() => void save({ textSize: item.id as TextSize }, `Taille du texte : ${item.label.toLowerCase()}.`)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="field-hint">
          {isLanClient()
            ? "S’applique uniquement sur cet appareil."
            : "Agrandit tout Stockat, menus et boutons compris."}
        </span>
      </div>
      <label className="check-row">
        <input
          type="checkbox"
          checked={Boolean(settings.hidePurchasePrices)}
          disabled={busy}
          onChange={(e) =>
            void save(
              { hidePurchasePrices: e.target.checked },
              e.target.checked ? "Prix d’achat masqués en boutique." : "Prix d’achat affichés.",
            )
          }
        />
        <span>
          <strong>Masquer les prix d&apos;achat et les marges</strong> sur la page Articles et le tableau de bord
          <small>Utile si vos clients peuvent voir l&apos;écran. Les prix restent visibles dans la fiche de chaque article.</small>
        </span>
      </label>
    </div>
  );
}
