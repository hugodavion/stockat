"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import { saveSettings } from "@/lib/db";
import { VAT_ANSWERS, vatAnswerSettings } from "@/lib/vatQuestion";

/** Dashboard card asking once whether the shop charges VAT (shops installed before the question). */
export function VatQuestion({ onAnswered, onLater }: { onAnswered: () => void; onLater: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function answer(id: (typeof VAT_ANSWERS)[number]["id"]) {
    setBusy(true);
    setError("");
    try {
      await saveSettings(vatAnswerSettings(id));
      onAnswered();
    } catch {
      setError("Impossible d'enregistrer votre réponse. Réessayez.");
      setBusy(false);
    }
  }

  return (
    <section className="panel vat-question" aria-labelledby="vat-question-title">
      <h2 id="vat-question-title">Votre boutique facture-t-elle la TVA ?</h2>
      <p className="muted">
        Une seule fois : la réponse est gardée et règle vos bons de vente. Vous pourrez la changer dans Réglages › Boutique et bon de vente.
      </p>
      <div className="page-actions">
        {VAT_ANSWERS.map((item) => (
          <Button key={item.id} type="button" variant="secondary" disabled={busy} onClick={() => void answer(item.id)}>
            {item.label}
          </Button>
        ))}
        <button type="button" className="text-btn" onClick={onLater}>
          Je verrai plus tard
        </button>
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
