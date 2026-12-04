"use client";

import { Button } from "@/components/ui";
import { useUpdateState } from "@/hooks/useUpdateState";
import { updateBanner, updateStatusText } from "@/lib/updates";

export function UpdateCheck() {
  const [state, setState] = useUpdateState();
  const banner = updateBanner(state);
  return (
    <div className="form-stack padded">
      <p>{updateStatusText(state)}</p>
      {banner?.percent != null ? (
        <span className="update-progress" aria-hidden="true">
          <span style={{ width: `${banner.percent}%` }} />
        </span>
      ) : null}
      <div className="page-actions">
        <Button
          type="button"
          variant="secondary"
          disabled={!state || state.status === "checking" || state.status === "downloading" || state.status === "unsupported"}
          onClick={() => void window.stockat?.checkForUpdate?.().then(setState)}
        >
          Rechercher une mise à jour
        </Button>
        {state?.status === "ready" ? (
          <Button type="button" onClick={() => void window.stockat?.installUpdate?.()}>
            Installer maintenant
          </Button>
        ) : null}
      </div>
    </div>
  );
}
