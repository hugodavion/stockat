"use client";

import { useState } from "react";
import { Button, Field } from "@/components/ui";
import { saveSettings } from "@/lib/db";
import { loadExample } from "@/lib/seed";

export function Onboarding({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function start(withExample: boolean) {
    if (!name.trim()) {
      setError("Indiquez le nom de la boutique avant de continuer.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await saveSettings({
        businessName: name.trim(),
        exampleLoaded: withExample ? 1 : 0,
        onboarded: 1,
      });
      if (withExample) await loadExample();
      onDone();
    } catch {
      setError("Impossible de préparer le registre. Réessayez.");
      setBusy(false);
    }
  }

  return (
    <div className="welcome">
      <div className="welcome-card" aria-busy={busy}>
        <p className="eyebrow">Stockat</p>
        <h1>On commence ici, une seule fois.</h1>
        <p className="lead">
          Stockat sert à noter vos meubles, vos achats et vos ventes. Tout reste sur cet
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
        <p className="muted">
          Le stock d’ouverture correspond à ce que vous possédez avant la première entrée ou vente.
          Toute correction ultérieure sera enregistrée dans le journal.
        </p>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <div className="welcome-choices">
          <div className="welcome-choice">
            <p>
              <strong>Vous avez vos meubles.</strong> L’outil s’ouvre vide. Vous ajoutez les
              articles un par un, à la main ou dans « Par écrit ».
            </p>
            <Button disabled={busy} onClick={() => void start(false)}>
              Entrer dans Stockat
            </Button>
          </div>
          <div className="welcome-choice">
            <p>
              <strong>Vous voulez d’abord regarder.</strong> On met quelques meubles fictifs pour
              visiter. Ce n’est pas votre vrai stock. Un bandeau en haut du tableau permet de
              quitter l’exemple et d’ouvrir votre registre vide.
            </p>
            <Button variant="secondary" disabled={busy} onClick={() => void start(true)}>
              Ouvrir avec un exemple
            </Button>
          </div>
        </div>
        {busy ? (
          <p className="sr-only" role="status" aria-live="polite">
            Préparation de Stockat...
          </p>
        ) : null}
      </div>
    </div>
  );
}
