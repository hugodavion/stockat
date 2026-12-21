"use client";

import { useState } from "react";
import { Button, Field, Modal } from "@/components/ui";
import { useWebSync } from "@/components/WebSyncProvider";
import type { WebOrder } from "@/lib/types";

function orderSummary(order: WebOrder): string {
  const payload = order.payload && typeof order.payload === "object" ? (order.payload as Record<string, unknown>) : {};
  const customer =
    payload.customer && typeof payload.customer === "object" ? (payload.customer as Record<string, unknown>) : {};
  const customerName = typeof customer.name === "string" && customer.name.trim() ? customer.name.trim() : "Client inconnu";
  return `${order.kind === "reservation" ? "Réservation" : "Vente"} · ${customerName} · ${order.externalOrderId}`;
}

export function WebSyncSiderButton() {
  const { config, syncing, conflicts, syncNow } = useWebSync();
  if (!config?.enabled) return null;
  const label = syncing
    ? "Synchro…"
    : conflicts.length > 0
      ? `Synchro (${conflicts.length} !)`
      : config.lastSyncError
        ? "Synchro (erreur)"
        : "Synchroniser";
  return (
    <Button
      type="button"
      variant="secondary"
      disabled={syncing || config.pausedAfterRestore}
      onClick={() => void syncNow()}
      title={config.lastSyncError || (config.lastSyncAt ? `Dernière synchro : ${new Date(config.lastSyncAt).toLocaleString("fr-FR")}` : "Synchroniser la boutique en ligne")}
    >
      {label}
    </Button>
  );
}

export function WebSyncBanner() {
  const { config, conflicts, syncing, syncNow, retryConflict, dismissConflict, resumeAfterRestore } = useWebSync();
  const [modalOpen, setModalOpen] = useState(false);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  if (!config?.enabled && !config?.pausedAfterRestore && !conflicts.length) return null;

  async function onRetry(externalOrderId: string) {
    setBusyId(externalOrderId);
    setError("");
    try {
      const result = await retryConflict(externalOrderId);
      if (result?.outcome === "conflict") {
        setError(result.errorMessage || "Le conflit persiste.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de réessayer l’import.");
    } finally {
      setBusyId(null);
    }
  }

  async function onDismiss(externalOrderId: string) {
    setBusyId(externalOrderId);
    setError("");
    try {
      await dismissConflict(externalOrderId, reasons[externalOrderId] ?? "Traitée hors Stockat");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de classer la commande.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      {config?.pausedAfterRestore ? (
        <div className="toast" role="alert">
          <span>
            Sauvegarde restaurée ou données réinitialisées : la synchronisation web est en pause. Vérifiez votre stock avant de reprendre.
          </span>{" "}
          <Button type="button" variant="ghost" disabled={syncing} onClick={() => void resumeAfterRestore()}>
            Reprendre la synchronisation
          </Button>
        </div>
      ) : null}

      {conflicts.length > 0 ? (
        <div className="toast" role="alert">
          <span>
            {conflicts.length} commande{conflicts.length > 1 ? "s" : ""} web à vérifier (non importée{conflicts.length > 1 ? "s" : ""}).
          </span>{" "}
          <Button type="button" variant="ghost" onClick={() => setModalOpen(true)}>
            Voir les conflits
          </Button>
        </div>
      ) : null}

      {modalOpen ? (
        <Modal
          open
          wide
          title="Commandes web à vérifier"
          subtitle="Ces commandes n’ont pas été acquittées côté site afin de préserver la cohérence du stock."
          onClose={() => setModalOpen(false)}
        >
          <div className="form-stack">
            {error ? <p className="form-error">{error}</p> : null}
            {conflicts.length === 0 ? (
              <p className="muted">Aucun conflit restant.</p>
            ) : (
              conflicts.map((order) => (
                <div
                  key={order.externalOrderId}
                  className="panel form-stack padded"
                  style={{ background: "var(--inset)", border: "1px solid var(--line)", boxShadow: "none" }}
                >
                  <strong>{orderSummary(order)}</strong>
                  <p className="form-error" style={{ margin: 0 }}>{order.errorMessage || "Conflit détecté."}</p>
                  <Field label="Motif si classée (traitée / annulée sur le site)">
                    <input
                      type="text"
                      value={reasons[order.externalOrderId] ?? ""}
                      onChange={(event) =>
                        setReasons((prev) => ({ ...prev, [order.externalOrderId]: event.target.value }))
                      }
                      placeholder="Ex. Article déjà vendu en boutique, client remboursé"
                    />
                  </Field>
                  <div className="page-actions">
                    <Button
                      type="button"
                      disabled={busyId === order.externalOrderId}
                      onClick={() => void onRetry(order.externalOrderId)}
                    >
                      Réessayer l’import
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busyId === order.externalOrderId}
                      onClick={() => void onDismiss(order.externalOrderId)}
                    >
                      Classer (traitée hors Stockat)
                    </Button>
                  </div>
                </div>
              ))
            )}
            <div className="page-actions">
              <Button type="button" variant="secondary" disabled={syncing || !config?.enabled} onClick={() => void syncNow()}>
                {syncing ? "Synchronisation…" : "Synchroniser maintenant"}
              </Button>
              <Button type="button" onClick={() => setModalOpen(false)}>
                Fermer
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
