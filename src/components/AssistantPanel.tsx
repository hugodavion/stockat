"use client";

import { useEffect, useRef, useState } from "react";
import { AssistantCreateSheet } from "@/components/AssistantCreateSheet";
import { Button } from "@/components/ui";
import { useInventoryContext } from "@/components/InventoryProvider";
import { useInventory } from "@/hooks/useInventory";
import {
  emptySession,
  getCreateSheet,
  handleAssistantTurn,
  HELP,
  HELP_EXAMPLES,
  patchCreateSheet,
  type AssistantReply,
  type AssistantSession,
  type CreateSheetPatch,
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
      text: HELP,
      suggestions: HELP_EXAMPLES,
    },
  ]);
  const log = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const launch = useRef<HTMLButtonElement>(null);
  const sessionRef = useRef(session);
  const sheet = getCreateSheet(session);
  const snapshot = { rows, parties, stats, settings };

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  function closePanel() {
    setOpen(false);
    window.requestAnimationFrame(() => launch.current?.focus());
  }

  function lineFromReply(reply: AssistantReply): ChatLine {
    return {
      id: newId(),
      role: "assistant",
      text: reply.text,
      confirmable: reply.confirmable,
      receiptId: reply.receiptId,
      suggestions: reply.suggestions,
    };
  }

  function applySheet(patch: CreateSheetPatch) {
    const result = patchCreateSheet(sessionRef.current, patch, snapshot);
    sessionRef.current = result.session;
    setSession(result.session);
    if (!result.reply) return;
    setLines((prev) => {
      if (result.replacePending) {
        const next = [...prev];
        for (let i = next.length - 1; i >= 0; i -= 1) {
          if (next[i].role === "assistant" && next[i].confirmable) {
            next[i] = {
              ...next[i],
              text: result.reply!.text,
              confirmable: result.reply!.confirmable,
              suggestions: result.reply!.suggestions,
            };
            return next;
          }
        }
      }
      return [...prev, lineFromReply(result.reply!)];
    });
  }

  useEffect(() => {
    if (open) composer.current?.focus();
  }, [open]);

  useEffect(() => {
    const confirm = log.current?.querySelector(".assistant-line.pending .assistant-confirm");
    if (confirm) {
      confirm.scrollIntoView({ block: "nearest" });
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
      const reply = await handleAssistantTurn(text, sessionRef.current, snapshot);
      sessionRef.current = reply.session;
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
      className={sheet ? "assistant-dock wide" : "assistant-dock"}
      id="assistant-panel"
      aria-labelledby="assistant-title"
      aria-busy={busy}
    >
      <header className="assistant-head">
        <div>
          <strong id="assistant-title">Par écrit</strong>
          <p>
            {sheet
              ? "La fiche s'ouvre à côté. On la complète ensemble, rien n'est écrit sans votre accord."
              : "Je relis chaque champ. Rien n’est écrit sans votre accord."}
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={closePanel} aria-label="Fermer">
          ×
        </button>
      </header>
      {busy ? (
        <p className="assistant-load" role="status">
          Réflexion en cours...
        </p>
      ) : null}
      <div className="assistant-body">
        <div className="assistant-chat">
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
              placeholder="Ex. vends la table 250"
            />
            {busy ? (
              <span className="sr-only" role="status">
                Réflexion en cours...
              </span>
            ) : null}
            <Button type="submit" disabled={busy || !draft.trim()}>
              Envoyer
            </Button>
          </form>
        </div>
        {sheet ? (
          <AssistantCreateSheet
            sheet={sheet}
            busy={busy}
            onPatch={applySheet}
            onConfirm={() => void send("oui")}
            onCancel={() => void send("non")}
          />
        ) : null}
      </div>
    </section>
  );
}
