"use client";

import { legalIdWarning } from "@/lib/legalId";
import { useState } from "react";
import { Button, Field } from "@/components/ui";
import { compressLogo } from "@/lib/image";
import type { Settings } from "@/lib/types";
import { useSettingsSaver } from "@/components/settings/useSettingsSaver";

export function IdentityForm({ settings, onSaved }: { settings: Settings; onSaved: (message: string) => void }) {
  const [businessName, setBusinessName] = useState(settings.businessName);
  const [ownerName, setOwnerName] = useState(settings.ownerName);
  const [address, setAddress] = useState(settings.address ?? "");
  const [phone, setPhone] = useState(settings.phone ?? "");
  const [siret, setSiret] = useState(settings.siret ?? "");
  const { save, busy, error, setError } = useSettingsSaver(onSaved);

  /** Saves a text field when the user leaves it, only if it changed. */
  function saveText(key: "businessName" | "ownerName" | "address" | "phone" | "siret", value: string) {
    const clean = value.trim();
    if (key === "businessName" && !clean) {
      setError("Le nom de la boutique est obligatoire.");
      return;
    }
    if (clean === (settings[key] ?? "")) return;
    void save({ [key]: clean });
  }

  async function onLogo(file: File | undefined) {
    if (!file) return;
    try {
      await save({ shopLogo: await compressLogo(file) }, "Logo enregistré.");
    } catch {
      setError("Impossible de lire cette image.");
    }
  }

  return (
    <div className="form-stack padded">
      <Field label="Nom de la boutique">
        <input
          value={businessName}
          onChange={(e) => setBusinessName(e.target.value)}
          onBlur={() => saveText("businessName", businessName)}
          placeholder="Atelier Dupont"
          required
        />
      </Field>
      <Field label="Votre nom">
        <input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} onBlur={() => saveText("ownerName", ownerName)} />
      </Field>
      <Field label="Adresse">
        <textarea rows={2} value={address} onChange={(e) => setAddress(e.target.value)} onBlur={() => saveText("address", address)} />
      </Field>
      <div className="two-col">
        <Field label="Téléphone">
          <input
            type="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            onBlur={() => saveText("phone", phone)}
          />
        </Field>
        <Field label="SIRET ou SIREN" hint={legalIdWarning(siret) || "14 chiffres (SIRET) ou 9 chiffres (SIREN). Le SIREN est imprimé sur les bons."}>
          <input value={siret} onChange={(e) => setSiret(e.target.value)} onBlur={() => saveText("siret", siret)} />
        </Field>
      </div>
      <div className="field">
        <span className="field-label">Logo de votre boutique</span>
        <div className="logo-field">
          {settings.shopLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={settings.shopLogo} alt="Logo de la boutique" className="logo-preview" />
          ) : (
            <span className="logo-placeholder">Pas de logo</span>
          )}
          <div className="page-actions">
            <label className="btn btn-secondary">
              {settings.shopLogo ? "Changer le logo" : "Ajouter un logo"}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                disabled={busy}
                onChange={(event) => {
                  void onLogo(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
            </label>
            {settings.shopLogo ? (
              <Button type="button" variant="ghost" disabled={busy} onClick={() => void save({ shopLogo: "" }, "Logo retiré.")}>
                Retirer
              </Button>
            ) : null}
          </div>
        </div>
        <span className="field-hint">Imprimé en haut du bon de vente. Une image sur fond transparent (PNG) donne le meilleur rendu.</span>
      </div>
      {settings.shopLogo ? (
        <label className="check-row">
          <input
            type="checkbox"
            checked={Boolean(settings.logoOnLabels)}
            disabled={busy}
            onChange={(e) => void save({ logoOnLabels: e.target.checked })}
          />
          <span>
            <strong>Mettre aussi le logo sur les étiquettes prix</strong>
            <small>Il remplace le nom de la boutique en haut de l&apos;étiquette.</small>
          </span>
        </label>
      ) : null}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <p className="autosave-hint">Chaque changement est enregistré automatiquement.</p>
    </div>
  );
}
