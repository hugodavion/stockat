"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui";

type ConfirmRequest = {
  title: string;
  text: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
};

type Pending = ConfirmRequest & { resolve: (ok: boolean) => void };

let pending: Pending | null = null;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

export function confirmAction(request: ConfirmRequest): Promise<boolean> {
  return new Promise((resolve) => {
    pending = { ...request, resolve };
    notify();
  });
}

export function ConfirmHost() {
  const [, setTick] = useState(0);
  const dialog = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const onChange = () => setTick((value) => value + 1);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }, []);

  const current = pending;

  useEffect(() => {
    if (!current) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const root = dialog.current;
    const modalRoot = root?.parentElement;
    const siblings = modalRoot?.parentElement
      ? Array.from(modalRoot.parentElement.children).filter(
          (element): element is HTMLElement => element instanceof HTMLElement && element !== modalRoot,
        )
      : [];
    const previousInert = siblings.map((element) => element.inert);
    siblings.forEach((element) => {
      element.inert = true;
    });
    const focusableSelector =
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        pending = null;
        notify();
        current.resolve(false);
        return;
      }
      if (event.key !== "Tab" || !root) return;

      const focusable = Array.from(root.querySelectorAll<HTMLElement>(focusableSelector));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
        root.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    root?.querySelector<HTMLElement>("[data-initial-focus]")?.focus();

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      siblings.forEach((element, index) => {
        element.inert = previousInert[index];
      });
      previouslyFocused?.focus();
    };
  }, [current]);

  if (!current) return null;
  const request = current;

  function finish(ok: boolean) {
    pending = null;
    notify();
    request.resolve(ok);
  }

  return (
    <div className="modal-root confirm-root">
      <button className="modal-backdrop" type="button" aria-label="Annuler" onClick={() => finish(false)} />
      <div
        ref={dialog}
        className="confirm-panel"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
      >
        <h2 id={titleId}>{request.title}</h2>
        <p id={descriptionId}>{request.text}</p>
        <div className="confirm-actions">
          <Button type="button" variant="ghost" data-initial-focus onClick={() => finish(false)}>
            {request.cancelLabel || "Annuler"}
          </Button>
          <Button
            type="button"
            variant={request.danger ? "danger" : "primary"}
            onClick={() => finish(true)}
          >
            {request.confirmLabel || "Continuer"}
          </Button>
        </div>
      </div>
    </div>
  );
}
