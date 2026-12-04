"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Modal } from "@/components/ui";
import { exportBackup } from "@/lib/backup";
import type { ExternalDrive } from "@/lib/desktop";
import { externalCopyDue, snoozeUntil } from "@/lib/externalCopy";

type Step = "intro" | "plug" | "copying" | "done" | "error";

/** "KINGSTON (E:)", or "le lecteur E:" for a drive with no name. */
const driveName = (drive: ExternalDrive) => (drive.label ? `${drive.label} (${drive.letter}:)` : `le lecteur ${drive.letter}:`);

/**
 * Guided copy on a USB key or an external disk, made for people who never use
 * the file explorer: they plug the drive in, Stockat finds it and copies
 * everything, then says when it can be removed. A drive plugged in while the
 * window is open is copied to without any other click.
 */
export function ExternalCopyDialog({
  intro = false,
  close,
  onLater,
  onDone,
}: {
  /** Start with the weekly reminder text and its "Plus tard" button. */
  intro?: boolean;
  close: () => void;
  onLater?: () => void;
  onDone?: (at: string) => void;
}) {
  const [step, setStep] = useState<Step>(intro ? "intro" : "plug");
  const [drives, setDrives] = useState<ExternalDrive[]>([]);
  const [target, setTarget] = useState<ExternalDrive | null>(null);
  const [error, setError] = useState("");
  // Guards the automatic copy: the scan keeps running until the step changes.
  const copying = useRef(false);

  async function copyTo(drive: ExternalDrive) {
    if (copying.current) return;
    copying.current = true;
    setTarget(drive);
    setStep("copying");
    try {
      const data = await exportBackup({ photos: false });
      const result = await window.stockat!.copyToExternalDrive!(drive.letter, JSON.stringify(data));
      setStep("done");
      onDone?.(result.at);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La copie n'a pas pu se faire.");
      setStep("error");
    } finally {
      copying.current = false;
    }
  }

  // While waiting for the drive: look for it every 1.5 s.
  useEffect(() => {
    if (step !== "plug") return;
    let active = true;
    let timer: number | undefined;
    const scan = async () => {
      const found = await window.stockat?.scanExternalDrives?.().catch(() => []);
      if (!active) return;
      setDrives(found ?? []);
      const fresh = (found ?? []).filter((drive) => drive.fresh);
      // Just plugged in for this copy: go ahead without asking.
      if (fresh.length === 1) {
        void copyTo(fresh[0]);
        return;
      }
      timer = window.setTimeout(() => void scan(), 1500);
    };
    void window.stockat?.beginExternalCopy?.().then(scan);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
    // copyTo only reads stable setters and the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const later = () => {
    onLater?.();
    close();
  };

  return (
    <Modal open onClose={step === "copying" ? () => undefined : intro && step === "intro" ? later : close} title="Copie sur clé USB">
      <div className="form-stack external-copy">
        {step === "intro" ? (
          <>
            <p className="external-copy-lead">C’est le moment de la copie de sécurité de la semaine.</p>
            <p>
              Vos données sont déjà sauvegardées sur cet ordinateur. Une copie sur une clé USB ou un disque dur
              externe les protège aussi d’une panne, d’un vol ou d’un incendie. Cela prend une minute.
            </p>
            <footer className="modal-actions">
              <span />
              <div className="page-actions">
                <Button type="button" variant="secondary" onClick={later}>
                  Me le rappeler demain
                </Button>
                <Button type="button" onClick={() => setStep("plug")}>
                  Faire la copie maintenant
                </Button>
              </div>
            </footer>
          </>
        ) : null}

        {step === "plug" ? (
          <>
            <p className="external-copy-lead">Branchez maintenant votre clé USB ou votre disque dur externe.</p>
            <p className="muted" role="status">
              Stockat le cherche et fera la copie tout seul dès qu’il sera branché.
            </p>
            {drives.length ? (
              <div className="external-copy-drives">
                {drives.map((drive) => (
                  <Button key={drive.letter} type="button" onClick={() => void copyTo(drive)}>
                    Copier sur {driveName(drive)}
                  </Button>
                ))}
              </div>
            ) : null}
            <p className="muted">
              Le lecteur est déjà branché mais n’apparaît pas ? Débranchez-le, attendez quelques secondes, puis
              rebranchez-le.
            </p>
            <footer className="modal-actions">
              <span />
              <Button type="button" variant="secondary" onClick={close}>
                Annuler
              </Button>
            </footer>
          </>
        ) : null}

        {step === "copying" && target ? (
          <p className="external-copy-lead" role="status">
            Copie en cours sur {driveName(target)}… Ne débranchez pas le lecteur.
          </p>
        ) : null}

        {step === "done" && target ? (
          <>
            <p className="external-copy-lead" role="status">
              C’est fait ! Vos données sont copiées sur {driveName(target)}.
            </p>
            <p>Vous pouvez retirer le lecteur et le ranger en lieu sûr, de préférence hors de la boutique.</p>
            <footer className="modal-actions">
              <span />
              <Button type="button" onClick={close}>
                Terminé
              </Button>
            </footer>
          </>
        ) : null}

        {step === "error" ? (
          <>
            <p className="form-error" role="alert">
              {error}
            </p>
            <footer className="modal-actions">
              <span />
              <div className="page-actions">
                <Button type="button" variant="secondary" onClick={close}>
                  Fermer
                </Button>
                <Button type="button" onClick={() => setStep("plug")}>
                  Réessayer
                </Button>
              </div>
            </footer>
          </>
        ) : null}
      </div>
    </Modal>
  );
}

/** Weekly reminder, shown once per opening of the app when a copy is due (desktop app only). */
export function ExternalCopyReminder({ ready, hasData }: { ready: boolean; hasData: boolean }) {
  const [open, setOpen] = useState(false);
  const checked = useRef(false);

  useEffect(() => {
    if (!ready || checked.current || !window.stockat?.getExternalCopyState) return;
    checked.current = true;
    void window.stockat
      .getExternalCopyState()
      .then((state) => setOpen(externalCopyDue(state, hasData, new Date())))
      .catch(() => undefined);
  }, [ready, hasData]);

  if (!open) return null;
  return (
    <ExternalCopyDialog
      intro
      close={() => setOpen(false)}
      onLater={() => void window.stockat?.snoozeExternalCopy?.(snoozeUntil(new Date())).catch(() => undefined)}
    />
  );
}
