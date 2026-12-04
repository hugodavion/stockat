import type { UpdateState } from "@/lib/desktop";

/** What the update banner should show for a given updater state, or null when nothing is shown. */
export type UpdateBannerContent = {
  tone: "progress" | "ready";
  title: string;
  detail: string;
  /** 0 to 100 while downloading, null when there is no bar to draw. */
  percent: number | null;
};

function clampPercent(value: number | null | undefined): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : 0;
}

/**
 * Banner content. Only a download in progress and a ready update are shown:
 * checks, "up to date" and network errors stay silent so the shop is never
 * interrupted for nothing.
 */
export function updateBanner(state: UpdateState | null): UpdateBannerContent | null {
  if (!state) return null;
  const version = state.version ? ` ${state.version}` : "";
  if (state.status === "downloading") {
    const percent = clampPercent(state.progress);
    return {
      tone: "progress",
      title: `Téléchargement de la nouvelle version de Stockat${version}… ${percent} %`,
      detail: "Vous pouvez continuer à travailler normalement. Vos données ne sont pas touchées.",
      percent,
    };
  }
  if (state.status === "ready") {
    return {
      tone: "ready",
      title: `La nouvelle version de Stockat${version} est prête.`,
      detail:
        "Elle s'installera toute seule quand vous fermerez Stockat. Vous pouvez aussi l'installer maintenant : Stockat se ferme, sauvegarde, puis se rouvre.",
      percent: null,
    };
  }
  return null;
}

/** One-line status for the Réglages › Mises à jour panel. */
export function updateStatusText(state: UpdateState | null): string {
  if (!state) return "Vérification automatique au démarrage.";
  const version = state.version ? ` ${state.version}` : "";
  switch (state.status) {
    case "unsupported":
      return "Mises à jour automatiques non disponibles pour cette installation (version portable).";
    case "checking":
      return "Recherche d'une nouvelle version…";
    case "up-to-date":
      return "Stockat est à jour.";
    case "downloading":
      return `Téléchargement de la version${version} : ${clampPercent(state.progress)} %. Vous pouvez continuer à travailler.`;
    case "ready":
      return `Version${version} prête : elle s'installera à la fermeture de Stockat.`;
    case "error":
      // The real cause, so a shop with a working connection can report it.
      return `La mise à jour n'a pas abouti${state.error ? ` (${state.error})` : ""}. Stockat réessaiera tout seul, ou cliquez sur « Rechercher une mise à jour ».`;
    default:
      return "Vérification automatique au démarrage.";
  }
}
