"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Button, Field } from "@/components/ui";
import type { LanAccessState, LanPairingInfo } from "@/lib/desktop";

function addressLabel(ip: string): string {
  if (ip.startsWith("100.")) return `${ip} (Tailscale / distant)`;
  if (ip.startsWith("192.168.")) return `${ip} (Wi-Fi local)`;
  if (ip.startsWith("10.") || ip.startsWith("172.")) return `${ip} (réseau privé)`;
  return ip;
}

export function LanAccessPanel({ onMessage }: { onMessage: (message: string) => void }) {
  const [state, setState] = useState<LanAccessState | null>(null);
  const [pairing, setPairing] = useState<LanPairingInfo | null>(null);
  const [selectedIp, setSelectedIp] = useState("");
  const [qrUrl, setQrUrl] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    const getter = window.stockat?.lanGetState;
    if (!getter) return;
    void getter()
      .then((next) => {
        if (alive) setState(next);
      })
      .catch(() => undefined);
    const interval = window.setInterval(() => {
      void getter()
        .then((next) => {
          if (alive) setState(next);
        })
        .catch(() => undefined);
    }, 5_000);
    return () => {
      alive = false;
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (!pairing) return;
    const ip = selectedIp && pairing.addresses.includes(selectedIp) ? selectedIp : pairing.addresses[0];
    const targetUrl = ip ? `http://${ip}:${pairing.port}/pair?t=${pairing.token}` : "";
    if (!targetUrl) return;
    let alive = true;
    void QRCode.toDataURL(targetUrl, { width: 220, margin: 1 })
      .then((url) => {
        if (alive) setQrUrl(url);
      })
      .catch(() => {
        if (alive) setQrUrl("");
      });
    return () => {
      alive = false;
    };
  }, [pairing, selectedIp]);

  useEffect(() => {
    if (!pairing) return;
    const update = () => {
      const left = Math.max(0, Math.ceil((new Date(pairing.expiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left === 0) {
        setPairing(null);
        setQrUrl("");
      }
    };
    update();
    const timer = window.setInterval(update, 1_000);
    return () => window.clearInterval(timer);
  }, [pairing]);

  async function toggleRunning() {
    setBusy(true);
    setError("");
    try {
      const next = state?.running
        ? await window.stockat?.lanStop?.()
        : await window.stockat?.lanStart?.();
      if (next) {
        setState(next);
        setPairing(null);
        setQrUrl("");
        onMessage(next.running ? "Accès téléphone et tablette activé." : "Accès téléphone et tablette arrêté.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de modifier le serveur local.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleAutoStart(checked: boolean) {
    try {
      const next = await window.stockat?.lanSetAutoStart?.(checked);
      if (next) setState(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible d’enregistrer cette préférence.");
    }
  }

  async function togglePreventSleep(checked: boolean) {
    try {
      const next = await window.stockat?.lanSetPreventSleep?.(checked);
      if (next) setState(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible d’enregistrer cette préférence.");
    }
  }

  async function startPairing() {
    setBusy(true);
    setError("");
    try {
      const info = await window.stockat?.lanCreatePairing?.();
      if (info) {
        setPairing(info);
        setSelectedIp(info.addresses[0] ?? "");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de créer un code d’appairage.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setBusy(true);
    setError("");
    try {
      const next = await window.stockat?.lanRevokeDevice?.(id);
      if (next) setState(next);
      onMessage("Appareil déconnecté.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de déconnecter cet appareil.");
    } finally {
      setBusy(false);
    }
  }

  async function revokeAll() {
    setBusy(true);
    setError("");
    try {
      const next = await window.stockat?.lanRevokeAll?.();
      if (next) setState(next);
      onMessage("Tous les appareils ont été déconnectés.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de déconnecter les appareils.");
    } finally {
      setBusy(false);
    }
  }

  const activeIp = pairing ? (selectedIp && pairing.addresses.includes(selectedIp) ? selectedIp : pairing.addresses[0] ?? "") : "";
  const minutes = Math.floor(secondsLeft / 60);
  const seconds = String(secondsLeft % 60).padStart(2, "0");

  return (
    <section className="panel span-all">
      <div className="panel-head">
        <h2>Téléphone et tablette (Wi-Fi local)</h2>
        <span>Toutes les fonctions Stockat sans envoyer de données sur Internet</span>
      </div>

      <div className="form-stack padded">
        <p className="muted" style={{ margin: 0 }}>
          À activer uniquement sur un Wi-Fi privé protégé par mot de passe (boutique ou maison), ou via Tailscale. Ne pas activer sur un Wi-Fi public.
          Si le téléphone ne charge pas la page, vérifiez que Windows est en profil « Réseau privé » et autorisez Stockat dans le pare-feu Windows.
        </p>

        <div className="page-actions">
          <Button type="button" disabled={busy || !state} onClick={() => void toggleRunning()}>
            {state?.running ? "Arrêter l’accès local" : "Activer l’accès téléphone / tablette"}
          </Button>
          {state?.running ? (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void startPairing()}>
              Connecter un appareil (QR / PIN)
            </Button>
          ) : null}
        </div>

        <label className="check-row">
          <input
            type="checkbox"
            checked={Boolean(state?.autoStart)}
            onChange={(event) => void toggleAutoStart(event.target.checked)}
          />
          <span>
            <strong>Démarrer automatiquement à l’ouverture de Stockat</strong>
            <small>Relance le serveur Wi-Fi local dès le démarrage du logiciel sur cet ordinateur.</small>
          </span>
        </label>

        <label className="check-row">
          <input
            type="checkbox"
            checked={Boolean(state?.preventSleep)}
            onChange={(event) => void togglePreventSleep(event.target.checked)}
          />
          <span>
            <strong>Empêcher la mise en veille du PC tant que l’accès mobile est actif</strong>
            <small>Évite que les téléphones et tablettes perdent la connexion pendant la journée.</small>
          </span>
        </label>

        {state?.running ? (
          <>
            <p className="muted" style={{ margin: 0 }}>
              Actif sur le port <strong>{state.port}</strong> · {state.activeConnections} connexion{state.activeConnections > 1 ? "s" : ""} en direct.
            </p>
            {state.portFallback ? (
              <p className="form-error">
                Le port par défaut 47322 était déjà occupé : Stockat utilise temporairement le port <strong>{state.port}</strong>.
                Scannez le nouveau QR code si vos appareils ne se reconnectent plus.
              </p>
            ) : null}
          </>
        ) : (
          <p className="muted" style={{ margin: 0 }}>Accès local arrêté (désactivé par défaut).</p>
        )}

        {error ? <p className="form-error">{error}</p> : null}

        {pairing ? (
          <div className="panel panel-inset form-stack padded" style={{ maxWidth: 440 }}>
            <strong>Nouveau code d’appairage ({minutes}:{seconds})</strong>
            <p style={{ fontSize: "2rem", letterSpacing: "0.25em", fontWeight: 700, margin: 0 }}>
              {pairing.pin}
            </p>
            {pairing.addresses.length > 1 ? (
              <Field label="Réseau pour le QR code">
                <select value={activeIp} onChange={(event) => setSelectedIp(event.target.value)}>
                  {pairing.addresses.map((ip) => (
                    <option key={ip} value={ip}>
                      {addressLabel(ip)}
                    </option>
                  ))}
                </select>
              </Field>
            ) : null}
            {qrUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={qrUrl}
                alt="QR code de connexion Stockat"
                width={220}
                height={220}
                style={{ borderRadius: 10, background: "#fff", padding: 8, width: 220, height: 220 }}
              />
            ) : null}
            <p className="muted" style={{ margin: 0, wordBreak: "break-all" }}>
              {activeIp ? (
                <>
                  Adresse : <code>http://{activeIp}:{pairing.port}/pair</code>
                </>
              ) : (
                "Aucune adresse réseau locale détectée (vérifiez la connexion Wi-Fi)."
              )}
            </p>
            <p className="muted" style={{ margin: 0 }}>Code valable une seule fois pendant 5 minutes.</p>
            <p className="muted" style={{ margin: 0 }}>
              Astuce : une fois ouvert sur le téléphone, utilisez « Ajouter à l’écran d’accueil » pour créer l’icône Stockat.
            </p>
          </div>
        ) : null}

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
            paddingTop: 8,
            borderTop: "1px solid var(--line)",
          }}
        >
          <h3 style={{ margin: 0, fontSize: 16 }}>Appareils autorisés ({state?.devices.length ?? 0})</h3>
          {state && state.devices.length > 0 ? (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => void revokeAll()}>
              Tout déconnecter
            </Button>
          ) : null}
        </div>
        {!state || state.devices.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>Aucun téléphone ni tablette connecté pour l’instant.</p>
        ) : (
          <div className="table-wrap">
            <table className="ledger">
              <thead>
                <tr>
                  <th>Appareil</th>
                  <th>Dernière activité</th>
                  <th>Expiration</th>
                  <th className="num">Action</th>
                </tr>
              </thead>
              <tbody>
                {state.devices.map((device) => (
                  <tr key={device.id}>
                    <td><strong>{device.name}</strong></td>
                    <td>{new Date(device.lastSeenAt).toLocaleString("fr-FR")}</td>
                    <td>{new Date(device.expiresAt).toLocaleDateString("fr-FR")}</td>
                    <td className="num">
                      <Button type="button" variant="ghost" disabled={busy} onClick={() => void revoke(device.id)}>
                        Révoquer
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
