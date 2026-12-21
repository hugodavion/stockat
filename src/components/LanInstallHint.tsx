"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui";
import { isLanClient } from "@/lib/lanClient";

const DISMISS_KEY = "stockat.lan.installHintDismissed.v1";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function subscribeEmpty() {
  return () => {};
}

function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || window.matchMedia?.("(display-mode: standalone)")?.matches === true;
}

function isIosDevice(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent || "";
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  return window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1;
}

function isDismissedInStorage(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Discrete helper banner shown only on LAN mobile/tablet browsers (hidden once
 * launched from the Home Screen icon or dismissed by the user).
 */
export function LanInstallHint() {
  const hydrated = useSyncExternalStore(subscribeEmpty, () => true, () => false);
  const [dismissed, setDismissed] = useState(false);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (!hydrated || !isLanClient()) return;
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstallEvent(null);
      setDismissed(true);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [hydrated]);

  if (!hydrated || !isLanClient() || dismissed || isDismissedInStorage() || isStandaloneMode()) {
    return null;
  }

  function dismiss() {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // Ignore storage quota / private browsing errors.
    }
  }

  async function installNow() {
    if (!installEvent) return;
    try {
      await installEvent.prompt();
      const choice = await installEvent.userChoice;
      if (choice.outcome === "accepted") dismiss();
    } catch {
      // Prompt dismissed or unsupported.
    } finally {
      setInstallEvent(null);
    }
  }

  const ios = isIosDevice();

  return (
    <div className="panel panel-inset lan-install-hint no-print" role="region" aria-label="Icône sur l’écran d’accueil">
      <div className="lan-install-hint-text">
        <strong>Accès rapide sans retaper l’adresse</strong>
        <p className="muted" style={{ margin: "2px 0 0" }}>
          {installEvent
            ? "Ajoutez l’icône Stockat sur votre écran d’accueil pour l’ouvrir comme une application."
            : ios
              ? "Touchez Partager (carré avec flèche ↑), puis « Sur l’écran d’accueil ». Au premier lancement depuis l’icône, saisissez une seule fois un code à 6 chiffres."
              : "Ouvrez le menu ⋮ du navigateur puis choisissez « Ajouter à l’écran d’accueil » pour créer l’icône Stockat."}
        </p>
      </div>
      <div className="page-actions">
        {installEvent ? (
          <Button type="button" variant="secondary" onClick={() => void installNow()}>
            Installer l’icône
          </Button>
        ) : null}
        <Button type="button" variant="ghost" onClick={dismiss}>
          Masquer
        </Button>
      </div>
    </div>
  );
}
