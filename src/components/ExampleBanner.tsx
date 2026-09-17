"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import { confirmAction } from "@/components/ConfirmHost";
import { useInventory } from "@/hooks/useInventory";
import { clearExample } from "@/lib/seed";

export function ExampleBanner() {
  const { settings } = useInventory();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (settings?.exampleLoaded !== 1) return null;

  async function leaveExample() {
    if (
      !(await confirmAction({
        title: "Ouvrir votre vrai registre",
        text: "Les meubles fictifs et leur journal seront retirés. Vos propres fiches restent. Le nom de la boutique ne change pas.",
        confirmLabel: "Quitter l'exemple",
      }))
    ) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await clearExample();
    } catch {
      setError("Impossible de retirer l'exemple. Réessayez.");
      setBusy(false);
    }
  }

  return (
    <div className="example-banner" role="status">
      <p>
        Vous visitez un catalogue d'exemple. Ce n'est pas votre stock.
      </p>
      <Button variant="secondary" disabled={busy} onClick={() => void leaveExample()}>
        Ouvrir mon vrai registre
      </Button>
      {error ? <p className="form-error">{error}</p> : null}
    </div>
  );
}
