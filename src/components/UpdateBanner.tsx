"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import { useUpdateState } from "@/hooks/useUpdateState";
import { updateBanner } from "@/lib/updates";

/**
 * Update banner pinned to the top of every page: download progress, then
 * "ready to install". Pinned (sticky) so it stays visible when the page is scrolled.
 */
export function UpdateBanner() {
  const [state] = useUpdateState();
  const [busy, setBusy] = useState(false);
  const content = updateBanner(state);
  if (!content) return null;

  return (
    <div className={`update-banner update-banner-${content.tone}`} role="status" aria-live="polite">
      <div className="update-banner-text">
        <strong>{content.title}</strong>
        <span>{content.detail}</span>
        {content.percent != null ? (
          <span
            className="update-progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={content.percent}
            aria-label="Progression du téléchargement"
          >
            <span style={{ width: `${content.percent}%` }} />
          </span>
        ) : null}
      </div>
      {content.tone === "ready" ? (
        <Button
          type="button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void window.stockat?.installUpdate?.().finally(() => setBusy(false));
          }}
        >
          {busy ? "Sauvegarde puis installation…" : "Installer maintenant"}
        </Button>
      ) : null}
    </div>
  );
}
