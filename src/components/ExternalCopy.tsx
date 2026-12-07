"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Modal } from "@/components/ui";
import { exportBackup, syncDesktopPhotos } from "@/lib/backup";
import type { ExternalDrive } from "@/lib/desktop";
import { externalCopyDue, snoozeUntil } from "@/lib/externalCopy";

type Step = "intro" | "plug" | "copying" | "done" | "error";

/** Seconds shown before copying to a drive just plugged in, so a card put in for something else can be refused. */
const COUNTDOWN = 3;

/** "KINGSTON (E:)", or "le lecteur E:" for a drive with no name. */
const driveName = (drive: ExternalDrive) => (drive.label ? `${drive.label} (${drive.letter}:)` : `le lecteur ${drive.letter}:`);

/**
 * Guided copy on a USB key or an external disk, made for people who never use
 * the file explorer: they plug the drive in, Stockat finds it and copies
 * everything, then says when it can be removed. A drive plugged in while the
 * window is open is copied to after a short countdown, with no other click.
 */
export function ExternalCopyDialog({
  intro = false,
  close,
  onLater,
  onDone,
}: {
  /** Start with the weekly reminder text; leaving without a copy then means "remind me tomorrow". */
  intro?: boolean;
  close: () => void;
  onLater?: () => void;
  onDone?: (at: string) => void;
}) {
  const [step, setStep] = useState<Step>(intro ? "intro" : "plug");
  const [drives, setDrives] = useState<ExternalDrive[]>([]);
  const [target, setTarget] = useState<ExternalDrive | null>(null);
  const [pending, setPending] = useState<ExternalDrive | null>(null);
  const [left, setLeft] = useState(COUNTDOWN);
  const [error, setError] = useState("");
  // Guards against a double copy (countdown and a click at the same moment).
  const copying = useRef(false);
  // Drives whose automatic copy was cancelled: not proposed again on their own.
  const refused = useRef(new Set<string>());
  // The list of drives already there is taken once, when the person is asked to plug in.
  const begun = useRef<Promise<void> | null>(null);

  async function copyTo(drive: ExternalDrive) {
    if (copying.current) return;
    copying.current = true;
    setPending(null);
    setTarget(drive);
    setStep("copying");
    try {
      const copy = window.stockat?.copyToExternalDrive;
      if (!copy) throw new Error("La copie sur clé n'est possible que dans l'application Stockat.");
      // Ensure newly added photos are synced to the local backup folder before copying to USB.
      await syncDesktopPhotos();
      const data = await exportBackup({ photos: false });
      const result = await copy(drive.letter, JSON.stringify(data));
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
    if (step !== "plug" || pending) return;
    let active = true;
    let timer: number | undefined;
    const scan = async () => {
      const found = (await window.stockat?.scanExternalDrives?.().catch(() => [])) ?? [];
      if (!active) return;
      setDrives(found);
      const fresh = found.filter((drive) => drive.fresh && !refused.current.has(drive.letter));
      // Just plugged in for this copy: count down, then copy without asking.
      if (fresh.length === 1) {
        setLeft(COUNTDOWN);
        setPending(fresh[0]);
        return;
      }
      timer = window.setTimeout(() => void scan(), 1500);
    };
    begun.current ??= window.stockat?.beginExternalCopy?.().catch(() => undefined) ?? Promise.resolve();
    void begun.current.then(scan);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [step, pending]);

  // Countdown before the automatic copy.
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => {
      if (left <= 1) void copyTo(pending);
      else setLeft(left - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
    // copyTo only uses setters and refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, left]);

  const later = () => {
    onLater?.();
    close();
  };
  // Leaving the weekly reminder without a copy postpones it to tomorrow.
  const leave = intro ? later : close;

  return (
    <Modal open onClose={step === "copying" ? () => undefined : step === "done" ? close : leave} title="Copie sur clé USB">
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

        {step === "plug" && pending ? (
          <>
            <p className="external-copy-lead" role="status">
              Clé trouvée : {driveName(pending)}. La copie commence dans {left} s.
            </p>
            <footer className="modal-actions">
              <span />
              <div className="page-actions">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    refused.current.add(pending.letter);
                    setPending(null);
                  }}
                >
                  Pas sur ce lecteur
                </Button>
                <Button type="button" onClick={() => void copyTo(pending)}>
                  Copier tout de suite
                </Button>
              </div>
            </footer>
          </>
        ) : null}

        {step === "plug" && !pending ? (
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
              <Button type="button" variant="secondary" onClick={leave}>
                Annuler
              </Button>
            </footer>
          </>
        ) : null}

        {step === "copying" && target ? (
          <>
            <p className="external-copy-lead" role="status">
              Copie en cours sur {driveName(target)}… Ne débranchez pas le lecteur.
            </p>
            <p className="muted">La première copie peut prendre quelques minutes s’il y a beaucoup de photos.</p>
          </>
        ) : null}

        {step === "done" && target ? (
          <>
            <p className="external-copy-lead" role="status">
              C’est fait ! Vos données sont copiées sur {driveName(target)}.
            </p>
            <p>
              Attendez que le voyant de la clé arrête de clignoter, puis retirez-la et rangez-la en lieu sûr, de
              préférence hors de la boutique.
            </p>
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
                <Button type="button" variant="secondary" onClick={leave}>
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
