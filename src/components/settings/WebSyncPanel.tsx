"use client";

import { useState } from "react";
import { Button, Field } from "@/components/ui";
import { useWebSync } from "@/components/WebSyncProvider";
import { useInventory } from "@/hooks/useInventory";
import { publishAllSellableProducts } from "@/lib/webSync";

export function WebSyncPanel({ onMessage, restricted = false }: { onMessage: (message: string) => void; restricted?: boolean }) {
  const { config, syncing, conflicts, refreshConfig, syncNow } = useWebSync();
  const { products } = useInventory();
  const [enabledDraft, setEnabledDraft] = useState<boolean | null>(null);
  const [baseUrlDraft, setBaseUrlDraft] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [autoSyncMinutesDraft, setAutoSyncMinutesDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const enabled = enabledDraft ?? config?.enabled ?? false;
  const baseUrl = baseUrlDraft ?? config?.baseUrl ?? "";
  const autoSyncMinutes = autoSyncMinutesDraft ?? String(config?.autoSyncMinutes ?? 5);

  const publishedCount = products.filter((item) => item.archived === 0 && item.webPublished === true).length;

  async function publishAll() {
    setBusy(true);
    setError("");
    try {
      const result = await publishAllSellableProducts();
      onMessage(
        `${result.updated} article${result.updated > 1 ? "s" : ""} ajouté${result.updated > 1 ? "s" : ""} au site${
          result.skippedZeroPrice ? ` (${result.skippedZeroPrice} ignoré${result.skippedZeroPrice > 1 ? "s" : ""} : prix 0 €)` : ""
        }.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Publication en masse impossible.");
    } finally {
      setBusy(false);
    }
  }

  if (restricted) {
    return (
      <section className="panel span-all">
        <div className="panel-head">
          <h2>Boutique en ligne</h2>
          <span>La configuration de la clé d’accès reste sur l’ordinateur</span>
        </div>
        <div className="form-stack padded">
          <p className="muted" style={{ margin: 0 }}>
            {config?.lastSyncAt ? `Dernière synchro : ${new Date(config.lastSyncAt).toLocaleString("fr-FR")}.` : "Aucune synchronisation récente."}
            {` Articles publiés : ${publishedCount}.`}
            {conflicts.length > 0 ? ` Conflits à vérifier : ${conflicts.length}.` : ""}
          </p>
          {config?.lastSyncError ? <p className="form-error">{config.lastSyncError}</p> : null}
          {error ? <p className="form-error">{error}</p> : null}
          <div className="page-actions">
            <Button type="button" disabled={busy || syncing || !config?.enabled} onClick={() => void syncNow()}>
              {syncing ? "Synchronisation…" : "Synchroniser maintenant"}
            </Button>
            <Button type="button" variant="secondary" disabled={busy || !config?.enabled} onClick={() => void publishAll()}>
              Publier tout le stock disponible
            </Button>
          </div>
        </div>
      </section>
    );
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const saver = window.stockat?.webSyncSaveConfig;
    if (!saver) return;
    setBusy(true);
    setError("");
    try {
      await saver({
        enabled,
        baseUrl,
        apiKey: apiKey.trim() || undefined,
        autoSyncMinutes: Number(autoSyncMinutes),
      });
      setApiKey("");
      setEnabledDraft(null);
      setBaseUrlDraft(null);
      setAutoSyncMinutesDraft(null);
      await refreshConfig();
      onMessage("Réglages de boutique en ligne enregistrés.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Enregistrement impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function testConnection() {
    const tester = window.stockat?.webSyncTest;
    if (!tester) return;
    setBusy(true);
    setError("");
    try {
      const result = await tester();
      if (!result.ok) {
        setError(result.error || "Connexion impossible.");
      } else {
        onMessage(
          `Connexion réussie${result.siteName ? ` avec ${result.siteName}` : ""}${
            result.protocolVersion ? ` (protocole v${result.protocolVersion})` : ""
          }.`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Test impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    const clearer = window.stockat?.webSyncClearConfig;
    if (!clearer) return;
    setBusy(true);
    setError("");
    try {
      await clearer();
      setApiKey("");
      setEnabledDraft(null);
      setBaseUrlDraft(null);
      setAutoSyncMinutesDraft(null);
      await refreshConfig();
      onMessage("Connexion à la boutique en ligne effacée.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible d’effacer la configuration.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel span-all">
      <div className="panel-head">
        <h2>Boutique en ligne</h2>
        <span>Désactivé par défaut · Protocole ouvert Stockat v1</span>
      </div>
      <form className="form-stack padded" onSubmit={(event) => void save(event)}>
        <label className="check-row">
          <input type="checkbox" checked={enabled} onChange={(event) => setEnabledDraft(event.target.checked)} />
          <span>
            <strong>Activer la synchronisation avec un site web</strong>
            <small>Publie les articles cochés « Publier sur le site » et importe les réservations ou ventes en ligne.</small>
          </span>
        </label>

        <div className="form-grid">
          <Field
            label="Adresse de l’API (HTTPS)"
            hint="Inclure /api/stockat si votre site utilise le chemin standard (ex. https://mon-site.fr/api/stockat)."
          >
            <input
              type="url"
              value={baseUrl}
              onChange={(event) => setBaseUrlDraft(event.target.value)}
              placeholder="https://mon-site.fr/api/stockat"
            />
          </Field>

          <Field
            label={config?.hasApiKey ? "Clé d’accès API (enregistrée et chiffrée)" : "Clé d’accès API"}
            hint="Chiffrée via Windows et jamais incluse dans les sauvegardes JSON."
          >
            <input
              type="password"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={config?.hasApiKey ? "Laisser vide pour conserver la clé actuelle" : "Coller votre clé API"}
              autoComplete="off"
            />
          </Field>
        </div>

        <div style={{ maxWidth: 320 }}>
          <Field label="Fréquence de synchronisation automatique">
            <select value={autoSyncMinutes} onChange={(event) => setAutoSyncMinutesDraft(event.target.value)}>
              <option value="0">Manuelle uniquement</option>
              <option value="5">Toutes les 5 minutes</option>
              <option value="15">Toutes les 15 minutes</option>
              <option value="30">Toutes les 30 minutes</option>
            </select>
          </Field>
        </div>

        <p className="muted" style={{ margin: 0 }}>
          {config?.lastSyncAt ? `Dernière synchro : ${new Date(config.lastSyncAt).toLocaleString("fr-FR")}. ` : ""}
          Articles publiés : <strong>{publishedCount}</strong>.
          {conflicts.length > 0 ? ` Conflits à vérifier : ${conflicts.length}.` : ""}
        </p>

        {config?.lastSyncError ? <p className="form-error">{config.lastSyncError}</p> : null}
        {error ? <p className="form-error">{error}</p> : null}

        <div className="page-actions">
          <Button type="submit" disabled={busy}>
            Enregistrer
          </Button>
          <Button type="button" variant="secondary" disabled={busy || !config?.hasApiKey} onClick={() => void testConnection()}>
            Tester la connexion
          </Button>
          <Button type="button" variant="secondary" disabled={busy || syncing || !config?.enabled} onClick={() => void syncNow()}>
            {syncing ? "Synchronisation…" : "Synchroniser maintenant"}
          </Button>
          <Button type="button" variant="ghost" disabled={busy || !config?.enabled} onClick={() => void publishAll()}>
            Publier tout le stock disponible
          </Button>
          {config?.baseUrl || config?.hasApiKey ? (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => void clear()}>
              Effacer
            </Button>
          ) : null}
        </div>
      </form>
    </section>
  );
}
