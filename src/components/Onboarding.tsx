"use client";

import { VAT_ANSWERS, vatAnswerSettings, type VatAnswer } from "@/lib/vatQuestion";
import { useState } from "react";
import { Button, Field } from "@/components/ui";
import { saveSettings } from "@/lib/db";

export function Onboarding({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [vat, setVat] = useState<VatAnswer | "">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function start() {
    if (!name.trim()) {
      setError("Indiquez le nom de la boutique avant de continuer.");
      return;
    }
    if (!vat) {
      setError("Dites si votre boutique facture la TVA avant de continuer.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await saveSettings({
        businessName: name.trim(),
        exampleLoaded: 0,
        onboarded: 1,
        // Asked once here; it can be changed in Réglages › Boutique et bon de vente.
        ...vatAnswerSettings(vat),
      });
      onDone();
    } catch {
      setError("Impossible de préparer Stockat. Réessayez.");
      setBusy(false);
    }
  }

  return (
    <div className="welcome">
      <form
        className="welcome-card"
        aria-busy={busy}
        onSubmit={(event) => {
          event.preventDefault();
          void start();
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/favicon.svg" alt="" aria-hidden="true" className="mark" />
          <p className="eyebrow" style={{ margin: 0 }}>Stockat</p>
        </div>
        <h1>On commence ici, une seule fois.</h1>
        <p className="lead">
          Stockat sert à noter vos articles (meubles, vêtements…), vos achats et vos ventes. Tout reste sur cet
          ordinateur. Cet écran disparaît ensuite.
        </p>
        <Field
          label="Nom de votre boutique"
          hint="Il s’affiche sur les bons de vente. Vous pourrez le changer dans les réglages."
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="ex. Dupont"
            autoFocus
            required
          />
        </Field>
        <fieldset className="field">
          <legend className="field-label">Votre boutique facture-t-elle la TVA ?</legend>
          {VAT_ANSWERS.map((item) => (
            <label key={item.id} className="check-row">
              <input type="radio" name="vat" value={item.id} checked={vat === item.id} onChange={() => setVat(item.id)} />
              <span>{item.label}</span>
            </label>
          ))}
          <span className="field-hint">Elle règle vos bons de vente. Vous pourrez la changer dans les réglages.</span>
        </fieldset>
        <p className="muted">
          Le stock d’ouverture correspond à ce que vous possédez avant la première entrée ou vente.
          Toute correction ultérieure sera enregistrée dans le journal.
        </p>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="welcome-actions">
          <Button type="submit" disabled={busy}>
            Entrer dans Stockat
          </Button>
        </div>
        {busy ? (
          <p className="sr-only" role="status" aria-live="polite">
            Préparation de Stockat...
          </p>
        ) : null}
      </form>
    </div>
  );
}
