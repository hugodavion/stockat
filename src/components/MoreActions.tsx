"use client";

import { useEffect, useRef } from "react";

/**
 * Secondary card actions behind one button, so each card shows only the two
 * actions used every day (Vendre, Fiche). Closes after a choice or a click elsewhere.
 */
export function MoreActions({ actions }: { actions: { label: string; onClick: () => void; disabled?: boolean }[] }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (ref.current?.open && !ref.current.contains(event.target as Node)) ref.current.open = false;
    };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);
  return (
    <details className="more-actions" ref={ref}>
      <summary className="btn btn-ghost" title="Imprimer l'étiquette, réserver, noter un achat">Plus</summary>
      <div className="more-actions-menu" role="menu">
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            role="menuitem"
            disabled={action.disabled}
            onClick={() => {
              if (ref.current) ref.current.open = false;
              action.onClick();
            }}
          >
            {action.label}
          </button>
        ))}
      </div>
    </details>
  );
}
