"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import type { UpdateState } from "@/lib/desktop";

/** Bandeau discret affiche quand une nouvelle version est prete a etre installee. */
export function UpdateBanner() {
  const [state, setState] = useState<UpdateState | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const desktop = window.stockat;
    if (!desktop?.onUpdateState || !desktop.getUpdateState) return;
    void desktop.getUpdateState().then(setState).catch(() => undefined);
    return desktop.onUpdateState(setState);
  }, []);

  if (state?.status !== "ready") return null;

  return (
    <div className="update-banner" role="status">
      <p>
        <strong>Une nouvelle version de Stockat ({state.version}) est prête.</strong> Vos données ne
        changent pas. Elle s&apos;installera à la prochaine fermeture, ou maintenant :
      </p>
      <Button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void window.stockat?.installUpdate?.().finally(() => setBusy(false));
        }}
      >
        {busy ? "Sauvegarde puis installation..." : "Redémarrer et installer"}
      </Button>
    </div>
  );
}
