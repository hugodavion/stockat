"use client";

import { useState } from "react";
import { Button, Field } from "@/components/ui";
import { confirmAction } from "@/components/ConfirmHost";
import { saveSettings } from "@/lib/db";
import { newId } from "@/lib/format";
import { MAX_CUSTOM_FIELDS } from "@/lib/customFields";
import { DEFAULT_DORMANT_DAYS } from "@/lib/stock";
import type { CustomField, Settings } from "@/lib/types";

export function ArticleSettingsForm({ settings, onMessage }: { settings: Settings; onMessage: (message: string) => void }) {
  const [fields, setFields] = useState<CustomField[]>(settings.customFields ?? []);
  const [draft, setDraft] = useState("");
  const [days, setDays] = useState(String(settings.dormantDays ?? DEFAULT_DORMANT_DAYS));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(next: CustomField[], dormant = days) {
    const n = Number(dormant);
    if (!Number.isSafeInteger(n) || n < 7 || n > 3650) {
      setError("Le stock dormant doit être compris entre 7 et 3650 jours.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await saveSettings({ customFields: next, dormantDays: n });
      setFields(next);
      onMessage("Réglages des fiches enregistrés.");
    } catch {
      setError("Impossible d’enregistrer.");
    } finally {
      setBusy(false);
    }
  }

  function add() {
    const label = draft.replace(/\s+/g, " ").trim().slice(0, 40);
    if (!label) return setError("Donnez un nom au champ.");
    if (fields.some((field) => field.label.toLocaleLowerCase("fr") === label.toLocaleLowerCase("fr"))) {
      return setError(`« ${label} » existe déjà.`);
    }
    if (fields.length >= MAX_CUSTOM_FIELDS) return setError(`${MAX_CUSTOM_FIELDS} champs maximum.`);
    setDraft("");
    void save([...fields, { id: newId(), label, onLabel: true }]);
  }

  return (
    <div className="form-stack padded">
      <p className="muted">
        Ajoutez les informations que vous notez sur chaque article (dimensions, matière, époque, état...). Elles
        apparaissent dans la fiche article et, si vous le souhaitez, sur les étiquettes.
      </p>
      {fields.length ? (
        <ul className="category-list">
          {fields.map((field) => (
            <li key={field.id}>
              <span className="category-name">{field.label}</span>
              <span className="category-actions">
                <label className="check-inline">
                  <input
                    type="checkbox"
                    checked={field.onLabel !== false}
                    disabled={busy}
                    onChange={(e) =>
                      void save(fields.map((item) => (item.id === field.id ? { ...item, onLabel: e.target.checked } : item)))
                    }
                  />
                  Sur l&apos;étiquette
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={async () => {
                    if (
                      await confirmAction({
                        title: "Retirer ce champ",
                        text: `« ${field.label} » ne sera plus affiché. Les valeurs déjà saisies sont gardées et reviendront si vous recréez le champ.`,
                        confirmLabel: "Retirer",
                      })
                    ) {
                      void save(fields.filter((item) => item.id !== field.id));
                    }
                  }}
                >
                  Retirer
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="category-add">
        <input
          value={draft}
          maxLength={40}
          placeholder="Nouveau champ (ex. Dimensions, Matière, Époque)"
          aria-label="Nouveau champ"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
          }}
        />
        <Button type="button" disabled={busy} onClick={add}>
          Ajouter
        </Button>
      </div>
      <Field label="Stock dormant après (jours)" hint="Une pièce en stock depuis plus longtemps est signalée sur le tableau de bord.">
        <input
          type="number"
          min={7}
          max={3650}
          value={days}
          onChange={(e) => setDays(e.target.value)}
          onBlur={() => Number(days) !== (settings.dormantDays ?? DEFAULT_DORMANT_DAYS) && void save(fields, days)}
        />
      </Field>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
