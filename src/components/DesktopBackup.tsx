"use client";

import { useEffect, useState } from "react";
import { exportBackup, listPhotoIds } from "@/lib/backup";
import { db, inventoryBus } from "@/lib/db";
import { closePastDays } from "@/lib/closuresStore";
import { archiveReceipts } from "@/lib/receiptsArchiveStore";
import { archiveRegister } from "@/lib/registerArchiveStore";
import type { Settings } from "@/lib/types";

/** Copie dans le dossier de sauvegarde les photos qui n'y sont pas encore. */
async function syncPhotos() {
  const desktop = window.stockat;
  if (!desktop?.backupPhotoIndex || !desktop.backupPhoto) return;
  const saved = new Set(await desktop.backupPhotoIndex());
  for (const id of await listPhotoIds()) {
    if (saved.has(id)) continue;
    const photo = await db.photos.get(id);
    if (photo) await desktop.backupPhoto(id, photo.dataUrl);
  }
}

export function DesktopBackup({ settings, ready }: { settings?: Settings; ready: boolean }) {
  const [error, setError] = useState("");

  // Ne depend que d'un booleen : les reglages sont recharges (nouvel objet) a
  // chaque modification, ce qui relancait l'effet et declenchait une sauvegarde
  // complete immediate au lieu d'attendre le regroupement prevu.
  const enabled = ready && Boolean(settings) && settings?.onboarded !== 0;

  useEffect(() => {
    if (!enabled) return;
    if (typeof window === "undefined" || !window.stockat?.saveBackup) return;

    let timer: number | undefined;
    let active = true;
    let currentSave: Promise<void> | null = null;
    let rerun = false;
    async function persist(): Promise<void> {
      if (currentSave) {
        // Une sauvegarde est en cours : on en refera une juste apres, pour
        // inclure la modification arrivee entre-temps.
        rerun = true;
        return currentSave;
      }
      currentSave = (async () => {
        try {
          // Sans les photos : elles sont copiees une seule fois, en fichiers,
          // a cote de la sauvegarde (voir syncPhotos).
          // Close the old days first so the backup carries them (optional setting).
          await closePastDays().catch((error: unknown) => console.error(error));
          const data = await exportBackup({ photos: false });
          await window.stockat?.saveBackup(JSON.stringify(data));
          await syncPhotos();
          // The backup itself is done: a failing archive copy below gets its own
          // message instead of claiming that the backup failed.
          const archiveErrors: string[] = [];
          // Copy of the purchase register with fingerprints (Documents › Stockat › sauvegardes › registre).
          await archiveRegister("courant").catch((error: unknown) => {
            console.error(error);
            archiveErrors.push("registre des achats");
          });
          // Same for the receipts book and its day closures (… › sauvegardes › recettes).
          await archiveReceipts("courant").catch((error: unknown) => {
            console.error(error);
            archiveErrors.push("livre des recettes");
          });
          if (active) {
            setError(
              archiveErrors.length
                ? `Sauvegarde faite, mais la copie du ${archiveErrors.join(" et du ")} n’a pas pu être enregistrée.`
                : "",
            );
          }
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
          if (rerun && active) {
            rerun = false;
            void persist();
          }
        }
      })();
      return currentSave;
    }

    const onBeforeClose = async () => {
      window.clearTimeout(timer);
      try {
        if (currentSave) await currentSave;
        // Like the other automatic backups, without the photos: they are already
        // copied one by one as files next to it, and the restore reads them back
        // from there. With them inside, this file grew past the 100 MB limit for a
        // shop with many photos and every close failed.
        await syncPhotos();
        const data = await exportBackup({ photos: false });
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
  }, [enabled]);

  return error ? (
    <p className="toast" role="alert">
      {error}
    </p>
  ) : null;
}
