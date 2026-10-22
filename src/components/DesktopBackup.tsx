"use client";

import { useEffect, useState } from "react";
import { exportBackup } from "@/lib/backup";
import { inventoryBus } from "@/lib/db";
import type { Settings } from "@/lib/types";

export function DesktopBackup({ settings, ready }: { settings?: Settings; ready: boolean }) {
  const [error, setError] = useState("");

  useEffect(() => {
    if (!ready || !settings || settings.onboarded === 0) return;
    if (typeof window === "undefined" || !window.stockat?.saveBackup) return;

    let timer: number | undefined;
    let active = true;
    let currentSave: Promise<void> | null = null;
    async function persist() {
      if (currentSave) return currentSave;
      currentSave = (async () => {
        try {
          const data = await exportBackup();
          await window.stockat?.saveBackup(JSON.stringify(data));
          if (active) setError("");
        } catch (saveError) {
          console.error(saveError);
          if (active) {
            setError(
              saveError instanceof Error
                ? `Sauvegarde automatique impossible : ${saveError.message}`
                : "Sauvegarde automatique impossible.",
            );
          }
        } finally {
          currentSave = null;
        }
      })();
      return currentSave;
    }

    const onBeforeClose = async () => {
      window.clearTimeout(timer);
      try {
        if (currentSave) await currentSave;
        const data = await exportBackup();
        await window.stockat?.saveBackup(JSON.stringify(data));
      } catch (saveError) {
        const message = saveError instanceof Error ? saveError.message : "Erreur inconnue";
        await window.stockat?.reportCloseBackupFailure(message);
      }
    };

    const onChange = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void persist();
      }, 1600);
    };

    void persist();
    inventoryBus.addEventListener("change", onChange);
    window.addEventListener("stockat:before-close", onBeforeClose);
    return () => {
      active = false;
      inventoryBus.removeEventListener("change", onChange);
      window.removeEventListener("stockat:before-close", onBeforeClose);
      window.clearTimeout(timer);
    };
  }, [ready, settings, settings?.onboarded]);

  return error ? (
    <p className="toast" role="alert">
      {error}
    </p>
  ) : null;
}
