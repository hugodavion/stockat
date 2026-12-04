"use client";

import { useState } from "react";
import { Field } from "@/components/ui";
import { MARGIN_MODES, marginModeOf } from "@/lib/margin";
import type { MarginMode, Settings } from "@/lib/types";
import { useSettingsSaver } from "@/components/settings/useSettingsSaver";

export function VatForm({ settings, onSaved }: { settings: Settings; onSaved: (message: string) => void }) {
  const [vatRate, setVatRate] = useState(String(settings.vatRate ?? 20));
  const [receiptFooter, setReceiptFooter] = useState(settings.receiptFooter ?? "");
  const { save, busy, error, setError } = useSettingsSaver(onSaved);
  const marginMode = marginModeOf(settings);
  const vatExempt = Boolean(settings.vatExempt);
  const marginScheme = !vatExempt && Boolean(settings.vatMarginScheme);

  function saveRate() {
    const n = Number(vatRate.replace(",", "."));
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      setError("Le taux de TVA doit être compris entre 0 et 100.");
      return;
    }
    if (n !== settings.vatRate) void save({ vatRate: n }, "Taux de TVA enregistré.");
  }

  return (
    <div className="form-stack padded">
      <label className="check-row">
        <input
          type="checkbox"
          checked={vatExempt}
          disabled={busy}
          onChange={(e) => {
            // Under the VAT franchise every sale is recorded at 0 % VAT.
            if (e.target.checked) setVatRate("0");
            void save(
              // The two schemes exclude each other: the franchise wins.
              e.target.checked ? { vatExempt: true, vatRate: 0, vatMarginScheme: false } : { vatExempt: false },
              e.target.checked ? "Franchise de TVA enregistrée." : "TVA réactivée : indiquez votre taux.",
            );
          }}
        />
        <span>
          <strong>Je ne facture pas la TVA</strong> (micro-entreprise, franchise en base)
          <small>Le bon de vente portera la mention « TVA non applicable, article 293 B du CGI ».</small>
        </span>
      </label>
      <label className="check-row">
        <input
          type="checkbox"
          checked={marginScheme}
          disabled={busy || vatExempt}
          onChange={(e) =>
            void save(
              // This scheme also sets how margins are read (net of the VAT due on the margin).
              e.target.checked ? { vatMarginScheme: true, marginMode: "tva-marge" } : { vatMarginScheme: false },
              e.target.checked ? "Régime de la TVA sur la marge enregistré." : "Régime de la TVA sur la marge retiré.",
            )
          }
        />
        <span>
          <strong>Je vends des biens d’occasion avec la TVA sur la marge</strong> (régime des biens d’occasion)
          <small>
            Le bon de vente n’affichera pas de TVA et portera la mention « Régime particulier – Biens d’occasion ».
            Les marges seront calculées nettes de la TVA due sur la marge.
          </small>
        </span>
      </label>
      <label className="check-row">
        <input
          type="checkbox"
          checked={Boolean(settings.closeDays)}
          disabled={busy}
          onChange={(e) =>
            void save(
              { closeDays: e.target.checked },
              e.target.checked ? "Les journées de plus de 7 jours seront figées." : "Les journées ne sont plus figées.",
            )
          }
        />
        <span>
          <strong>Figer les journées de plus de 7 jours</strong> (livre des recettes)
          <small>
            Les ventes de plus de 7 jours ne peuvent plus être modifiées ni ajoutées à leur date : une vente saisie en
            retard est comptée aujourd’hui. Utile pour un livre des recettes fiable. Si vous désactivez, les journées
            déjà clôturées gardent leur clôture mais peuvent de nouveau être modifiées ; le livre signalera alors
            tout écart.
          </small>
        </span>
      </label>
      <label className="check-row">
        <input
          type="checkbox"
          checked={Boolean(settings.consignment)}
          disabled={busy}
          onChange={(e) =>
            void save(
              { consignment: e.target.checked },
              e.target.checked ? "Le dépôt-vente est activé." : "Le dépôt-vente est masqué.",
            )
          }
        />
        <span>
          <strong>Dépôt-vente</strong>
          <small>
            Ajoute l’onglet « Dépôt-vente » : vendre des meubles confiés par des particuliers, garder une commission et
            suivre ce qui leur est dû. Seule la commission compte dans le chiffre d’affaires.
          </small>
        </span>
      </label>
      <div className="two-col">
        <Field label="Taux de TVA (%)" hint="Utilisé pour le CA HT / TTC et le bon de vente.">
          <input inputMode="decimal" value={vatRate} disabled={vatExempt || busy} onChange={(e) => setVatRate(e.target.value)} onBlur={saveRate} />
        </Field>
        <Field label="Prix saisis">
          <select
            value={settings.pricesAreTtc === 0 ? "ht" : "ttc"}
            disabled={busy}
            onChange={(e) => void save({ pricesAreTtc: e.target.value === "ttc" ? 1 : 0 })}
          >
            <option value="ttc">TTC</option>
            <option value="ht">Hors taxes</option>
          </select>
        </Field>
      </div>
      <Field
        label="Marge mise en avant"
        hint={`${MARGIN_MODES.find((item) => item.id === marginMode)?.hint ?? ""} Les trois marges restent visibles sur la page Chiffre d'affaires.`}
      >
        <select value={marginMode} disabled={busy} onChange={(e) => void save({ marginMode: e.target.value as MarginMode })}>
          {MARGIN_MODES.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Texte en bas du bon de vente" hint="Conditions, garantie, coordonnées bancaires… Laissez vide si inutile.">
        <textarea
          rows={3}
          maxLength={600}
          value={receiptFooter}
          placeholder="Ex. : Meubles anciens vendus en l'état. Garantie 3 mois sur la restauration."
          onChange={(e) => setReceiptFooter(e.target.value)}
          onBlur={() => {
            if (receiptFooter.trim() !== (settings.receiptFooter ?? "")) void save({ receiptFooter: receiptFooter.trim() });
          }}
        />
      </Field>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <p className="autosave-hint">Chaque changement est enregistré automatiquement.</p>
    </div>
  );
}
