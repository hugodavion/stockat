"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { useInventoryContext } from "@/components/InventoryProvider";
import { useInventory } from "@/hooks/useInventory";
import {
  emptySession,
  handleAssistantTurn,
  type AssistantSession,
} from "@/lib/assistant/engine";
import { newId } from "@/lib/format";

type ChatLine = {
  id: string;
  role: "user" | "assistant";
  text: string;
  confirmable?: boolean;
  receiptId?: string;
  suggestions?: string[];
};

export function AssistantPanel() {
  const { rows, parties, stats, settings, ready } = useInventory();
  const { openReceipt } = useInventoryContext();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<AssistantSession>(emptySession);
  const [lines, setLines] = useState<ChatLine[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Écrivez ce qu’il faut faire. Je relis chaque champ, vous dites oui. Rien n’est écrit avant.",
    },
  ]);
  const log = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const launch = useRef<HTMLButtonElement>(null);

  function closePanel() {
    setOpen(false);
    window.requestAnimationFrame(() => launch.current?.focus());
  }

  useEffect(() => {
    if (open) composer.current?.focus();
  }, [open]);

  useEffect(() => {
    const pending = log.current?.querySelector(".assistant-line.pending");
    if (pending) {
      pending.scrollIntoView({ block: "nearest" });
      return;
    }
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [lines, open]);

  async function send(value: string) {
    const text = value.trim();
    if (!text || busy || !ready) return;
    setBusy(true);
    setDraft("");
    setLines((prev) => [...prev, { id: newId(), role: "user", text }]);
    try {
      const reply = await handleAssistantTurn(text, session, {
        rows,
        parties,
        stats,
        settings,
      });
      setSession(reply.session);
      setLines((prev) => [
        ...prev,
        {
          id: newId(),
          role: "assistant",
          text: reply.text,
          confirmable: reply.confirmable,
          receiptId: reply.receiptId,
          suggestions: reply.suggestions,
        },
      ]);
    } catch {
      setLines((prev) => [
        ...prev,
        { id: newId(), role: "assistant", text: "Impossible d’écrire dans le registre pour le moment." },
      ]);
    }
    setBusy(false);
  }

  if (!open) {
    return (
      <button
        ref={launch}
        type="button"
        className="assistant-launch"
        aria-expanded="false"
        aria-controls="assistant-panel"
        onClick={() => setOpen(true)}
      >
        Par écrit
      </button>
    );
  }

  return (
    <section
      className="assistant-dock"
      id="assistant-panel"
      aria-labelledby="assistant-title"
      aria-busy={busy}
    >
      <header className="assistant-head">
        <div>
          <strong id="assistant-title">Par écrit</strong>
          <p>Je relis. Rien n’est écrit sans votre accord.</p>
        </div>
        <button type="button" className="icon-btn" onClick={closePanel} aria-label="Fermer">
          ×
        </button>
      </header>
      <div
        className="assistant-log"
        ref={log}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
      >
        {lines.map((line, index) => (
          <div key={line.id} className={`assistant-line ${line.role}${line.confirmable ? " pending" : ""}`}>
            <p>{line.text}</p>
            {line.confirmable && index === lines.length - 1 ? (
              <div className="assistant-confirm">
                <Button type="button" disabled={busy} onClick={() => void send("oui")}>
                  Oui, enregistrer cette ligne
                </Button>
                <Button type="button" variant="ghost" disabled={busy} onClick={() => void send("non")}>
                  Non, ne rien écrire
                </Button>
              </div>
            ) : null}
            {line.receiptId && index === lines.length - 1 ? (
              <div className="assistant-confirm">
                <Button type="button" onClick={() => openReceipt(line.receiptId!)}>
                  Voir le bon de vente
                </Button>
              </div>
            ) : null}
            {line.suggestions?.length && index === lines.length - 1 && !line.confirmable ? (
              <div className="assistant-suggestions">
                {line.suggestions.map((item) => (
                  <button key={item} type="button" onClick={() => void send(item)} disabled={busy}>
                    {item}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ))}
      </div>
      <form
        className="assistant-form"
        onSubmit={(event) => {
          event.preventDefault();
          void send(draft);
        }}
      >
        <label className="sr-only" htmlFor="assistant-message">
          Instruction à écrire dans le registre
        </label>
        <textarea
          ref={composer}
          id="assistant-message"
          rows={3}
          value={draft}
          disabled={busy}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send(draft);
            }
          }}
          placeholder="Une vente, une entrée, un stock..."
        />
        {busy ? (
          <span className="sr-only" role="status">
            Écriture en cours...
          </span>
        ) : null}
        <Button type="submit" disabled={busy || !draft.trim()}>
          Envoyer
        </Button>
      </form>
    </section>
  );
}
