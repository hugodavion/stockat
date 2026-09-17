"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Field } from "@/components/ui";
import { confirmAction } from "@/components/ConfirmHost";
import { useInventory } from "@/hooks/useInventory";
import { exportBackup, importBackup, resetAll } from "@/lib/backup";
import { buildWorkbookXml, saveExcelFile, saveTextFile } from "@/lib/excel";
import { formatDate } from "@/lib/format";
import { importArticles, parseArticleFile } from "@/lib/importExcel";
import { clearExample, loadExample } from "@/lib/seed";
import { saveSettings } from "@/lib/db";
import { isDesktop, type BackupInfo } from "@/lib/desktop";
import { THEMES } from "@/lib/settings";
import type { Settings, ThemeId } from "@/lib/types";

export function SettingsView() {
  const { settings, products, rows, movements, stats } = useInventory();
  const [message, setMessage] = useState("");
  const jsonRef = useRef<HTMLInputElement>(null);
  const excelRef = useRef<HTMLInputElement>(null);
  const [backupInfo, setBackupInfo] = useState<BackupInfo | null>(null);
  const [desktop] = useState(isDesktop);

  useEffect(() => {
    if (!window.stockat?.getBackupInfo) return;
    void window.stockat.getBackupInfo().then(setBackupInfo).catch(() => setMessage("Impossible de lire l’état des sauvegardes."));
  }, []);

  async function excel() {
    const xml = buildWorkbookXml(rows, movements, stats, settings);
    const stamp = formatDate(new Date().toISOString()).replaceAll("/", "-");
    await saveExcelFile(xml, `stockat-${stamp}.xls`);
    setMessage("Classeur enregistre.");
  }

  async function backup() {
    const data = await exportBackup();
    const stamp = formatDate(new Date().toISOString()).replaceAll("/", "-");
    await saveTextFile(
      JSON.stringify(data, null, 2),
      `stockat-sauvegarde-${stamp}.json`,
      "application/json",
    );
    setMessage("Sauvegarde exportee.");
  }

  async function safetyBackup() {
    const data = await exportBackup();
    const json = JSON.stringify(data, null, 2);
    if (window.stockat?.saveBackup) {
      await window.stockat.saveBackup(json);
      return;
    }
    const stamp = new Date().toISOString().replaceAll(":", "-");
    await saveTextFile(json, `stockat-avant-restauration-${stamp}.json`, "application/json");
  }

  async function onImportJson(file: File | undefined) {
    if (!file) return;
    try {
      if (file.size > 25_000_000) throw new Error("Le fichier dépasse la limite de 25 Mo.");
      const parsed: unknown = JSON.parse(await file.text());
      if (
        !(await confirmAction({
          title: "Restaurer une sauvegarde",
          text: "L'import remplace toutes les donnees actuelles.",
          confirmLabel: "Remplacer",
          danger: true,
        }))
      ) {
        return;
      }
      await safetyBackup();
      await importBackup(parsed);
      setMessage("Sauvegarde restaurée. Une copie de sécurité de l’ancien registre a été créée.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Impossible de restaurer ce fichier.");
    } finally {
      if (jsonRef.current) jsonRef.current.value = "";
    }
  }

  async function onImportExcel(file: File | undefined) {
    if (!file) return;
    try {
      const articles = parseArticleFile(await file.text());
      if (!articles.length) {
        setMessage("Aucune ligne d'article lisible dans ce fichier.");
        return;
      }
      const existingRefs = new Set(products.map((product) => product.reference.trim().toLocaleUpperCase("fr")));
      const creations = articles.filter((article) => !existingRefs.has(article.reference.trim().toLocaleUpperCase("fr"))).length;
      const updates = articles.length - creations;
      if (
        !(await confirmAction({
          title: "Importer des articles",
          text: `${creations} création${creations > 1 ? "s" : ""} et ${updates} mise${updates > 1 ? "s" : ""} à jour. Le stock d’ouverture des articles existants ne sera pas modifié.`,
          confirmLabel: "Importer",
        }))
      ) {
        return;
      }
      const result = await importArticles(articles);
      setMessage(`${result.created} cree${result.created > 1 ? "s" : ""}, ${result.updated} mis a jour.`);
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Fichier CSV ou XML illisible.");
    } finally {
      if (excelRef.current) excelRef.current.value = "";
    }
  }

  async function example() {
    await loadExample();
    setMessage(rows.length > 0 ? "Le catalogue n'est pas vide, rien n'a ete ajoute." : "Exemple charge.");
  }

  async function leaveExample() {
    if (
      !(await confirmAction({
        title: "Ouvrir votre vrai registre",
        text: "Les meubles fictifs et leur journal seront retirés. Vos propres fiches restent.",
        confirmLabel: "Quitter l'exemple",
      }))
    ) {
      return;
    }
    try {
      await clearExample();
      setMessage("Exemple retiré. Vous êtes sur votre registre.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Impossible de retirer l'exemple.");
    }
  }

  async function wipe() {
    if (
      !(await confirmAction({
        title: "Tout supprimer",
        text: "Faites une sauvegarde avant si besoin.",
        confirmLabel: "Continuer",
        danger: true,
      }))
    ) {
      return;
    }
    if (
      !(await confirmAction({
        title: "Derniere confirmation",
        text: "Catalogue, journal et chiffres seront effaces.",
        confirmLabel: "Vider le registre",
        danger: true,
      }))
    ) {
      return;
    }
    try {
      await safetyBackup();
      await resetAll();
      setMessage("Registre vidé. Une sauvegarde de sécurité a été créée.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Impossible de vider le registre.");
    }
  }

  async function chooseExtraDir() {
    const dir = await window.stockat?.chooseBackupDir();
    if (dir) {
      setBackupInfo((await window.stockat?.getBackupInfo()) ?? null);
      setMessage("Dossier externe enregistre. Une copie y sera deposee a chaque sauvegarde.");
    }
  }

  async function clearExtraDir() {
    await window.stockat?.clearExtraDir();
    setBackupInfo((await window.stockat?.getBackupInfo()) ?? null);
    setMessage("Copie externe desactivee.");
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Reglages</p>
          <h1>La boutique</h1>
        </div>
      </header>

      <section className="panel form-narrow">
        <div className="panel-head">
          <h2>Identite</h2>
        </div>
        {settings ? <IdentityForm settings={settings} onSaved={() => setMessage("Enregistre.")} /> : null}
      </section>

      <section className="panel form-narrow">
        <div className="panel-head">
          <h2>TVA</h2>
        </div>
        {settings ? <VatForm settings={settings} onSaved={() => setMessage("TVA enregistree.")} /> : null}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Couleurs</h2>
          <span>Thèmes conçus pour rester lisibles</span>
        </div>
        {settings ? (
          <ThemeForm settings={settings} onSaved={() => setMessage("Thème enregistré.")} />
        ) : null}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Export, import et sauvegarde</h2>
        </div>
        <div className="setting-grid">
          <article>
            <h3>Classeur Excel</h3>
            <p>
              Trois onglets : articles, journal, tableau de bord. Pour importer, utilisez le classeur
              exporté par Stockat, un CSV, ou un fichier Excel enregistré en CSV / XML Spreadsheet 2003.
            </p>
            <div className="page-actions">
              <Button variant="secondary" onClick={() => void excel()}>
                Exporter le classeur
              </Button>
              <Button variant="ghost" onClick={() => excelRef.current?.click()}>
                Importer Excel / CSV
              </Button>
              <input
                ref={excelRef}
                type="file"
                accept=".xls,.xml,.csv,text/csv,application/vnd.ms-excel"
                hidden
                onChange={(e) => void onImportExcel(e.target.files?.[0])}
              />
            </div>
          </article>
          <article>
            <h3>Sauvegarde complete</h3>
            <p>
              Fichier JSON avec tout le registre, photos comprises. Restaure l'ensemble. Dans l'application
              Windows, une copie est aussi écrite automatiquement dans Documents\Stockat\sauvegardes.
            </p>
            <div className="page-actions">
              <Button variant="secondary" onClick={() => void backup()}>
                Exporter
              </Button>
              <Button variant="ghost" onClick={() => jsonRef.current?.click()}>
                Restaurer
              </Button>
              <input
                ref={jsonRef}
                type="file"
                accept="application/json"
                hidden
                onChange={(e) => void onImportJson(e.target.files?.[0])}
              />
            </div>
          </article>
          {desktop ? (
            <article>
              <h3>Copie hors de l'ordinateur</h3>
              <p>
                Stockat écrit une sauvegarde à chaque modification dans{" "}
                {backupInfo?.dir || "Documents\\Stockat\\sauvegardes"}. Choisissez un second dossier (clé USB,
                Dropbox, Google Drive) pour en garder une copie ailleurs.
              </p>
              {backupInfo?.lastAt ? (
                <p className="muted">Derniere copie : {formatDate(backupInfo.lastAt)}</p>
              ) : null}
              {backupInfo?.extraDir ? <p className="muted">Dossier externe : {backupInfo.extraDir}</p> : null}
              <div className="page-actions">
                <Button variant="secondary" onClick={() => void chooseExtraDir()}>
                  Choisir un dossier externe
                </Button>
                {backupInfo?.extraDir ? (
                  <Button variant="ghost" onClick={() => void clearExtraDir()}>
                    Ne plus copier ailleurs
                  </Button>
                ) : null}
                <Button variant="ghost" onClick={() => void window.stockat?.openBackupFolder()}>
                  Ouvrir le dossier
                </Button>
              </div>
            </article>
          ) : (
            <article>
              <h3>Application Windows</h3>
              <p>
                Vous êtes dans le navigateur. Pour un logiciel local, lancez Stockat : les sauvegardes se
                feront alors toutes seules dans Documents, plus un dossier USB ou cloud si vous le choisissez.
              </p>
            </article>
          )}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Donnees</h2>
        </div>
        <div className="setting-grid">
          <article>
            <h3>Catalogue d'exemple</h3>
            {settings?.exampleLoaded === 1 ? (
              <>
                <p>
                  Vous visitez des meubles fictifs. Quitter l'exemple retire ce catalogue et son journal,
                  et ouvre votre vrai registre.
                </p>
                <Button variant="secondary" onClick={() => void leaveExample()}>
                  Ouvrir mon vrai registre
                </Button>
              </>
            ) : (
              <>
                <p>Charge quelques meubles fictifs pour visiter l'outil. Ne s'applique que si le registre est vide.</p>
                <Button variant="secondary" onClick={() => void example()}>
                  Charger l'exemple
                </Button>
              </>
            )}
          </article>
          <article>
            <h3>Tout effacer</h3>
            <p>Remet Stockat à zéro sur cet ordinateur. Irréversible sans sauvegarde.</p>
            <Button variant="danger" onClick={() => void wipe()}>
              Vider le registre
            </Button>
          </article>
        </div>
      </section>

      {message ? <p className="toast" role="status" aria-live="polite">{message}</p> : null}

      <p className="footnote">
        Stockat {process.env.NEXT_PUBLIC_APP_VERSION ?? "1.0.0"} garde le catalogue, le journal et le CA
        sur cet ordinateur. Par écrit reste hors ligne. Une mise à jour du logiciel ne touche pas au registre.
      </p>
    </div>
  );
}

function IdentityForm({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const [businessName, setBusinessName] = useState(settings.businessName);
  const [ownerName, setOwnerName] = useState(settings.ownerName);
  const [address, setAddress] = useState(settings.address ?? "");
  const [phone, setPhone] = useState(settings.phone ?? "");
  const [siret, setSiret] = useState(settings.siret ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function saveIdentity() {
    if (!businessName.trim()) {
      setError("Le nom de la boutique est obligatoire.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await saveSettings({
        businessName: businessName.trim(),
        ownerName: ownerName.trim(),
        address: address.trim(),
        phone: phone.trim(),
        siret: siret.trim(),
      });
      onSaved();
    } catch {
      setError("Impossible d’enregistrer l’identité de la boutique.");
      setBusy(false);
    }
  }

  return (
    <div className="form-stack padded">
      <Field label="Nom de la boutique">
        <input
          value={businessName}
          onChange={(e) => setBusinessName(e.target.value)}
          placeholder="Atelier Dupont"
          required
        />
      </Field>
      <Field label="Votre nom">
        <input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
      </Field>
      <Field label="Adresse">
        <textarea rows={2} value={address} onChange={(e) => setAddress(e.target.value)} />
      </Field>
      <div className="two-col">
        <Field label="Telephone">
          <input type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Field label="SIRET">
          <input value={siret} onChange={(e) => setSiret(e.target.value)} />
        </Field>
      </div>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <div className="modal-actions">
        <span />
        <Button type="button" disabled={busy} onClick={() => void saveIdentity()}>
          Enregistrer
        </Button>
      </div>
    </div>
  );
}

function ThemeForm({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const [theme, setTheme] = useState<ThemeId>(settings.theme);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function selectTheme(next: ThemeId) {
    setTheme(next);
    setBusy(true);
    setError("");
    try {
      await saveSettings({ theme: next });
      onSaved();
    } catch {
      setTheme(settings.theme);
      setError("Impossible d’enregistrer ce thème.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="theme-grid padded" role="radiogroup" aria-label="Thème de couleurs">
      {THEMES.map((item) => (
        <button
          key={item.id}
          type="button"
          className={`theme-choice theme-${item.id} ${theme === item.id ? "selected" : ""}`}
          role="radio"
          aria-checked={theme === item.id}
          disabled={busy}
          onClick={() => void selectTheme(item.id)}
        >
          <span className="theme-swatches" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <strong>{item.label}</strong>
          <small>{item.description}</small>
        </button>
      ))}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
    </div>
  );
}

function VatForm({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const [vatRate, setVatRate] = useState(String(settings.vatRate ?? 20));
  const [pricesAreTtc, setPricesAreTtc] = useState(settings.pricesAreTtc !== 0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function saveVat() {
    const n = Number(vatRate.replace(",", "."));
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      setError("Le taux de TVA doit être compris entre 0 et 100.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await saveSettings({ vatRate: n, pricesAreTtc: pricesAreTtc ? 1 : 0 });
      onSaved();
    } catch {
      setError("Impossible d’enregistrer la TVA.");
      setBusy(false);
    }
  }

  return (
    <div className="form-stack padded">
      <div className="two-col">
        <Field label="Taux de TVA (%)" hint="Utilise pour le CA HT / TTC et le bon de vente.">
          <input inputMode="decimal" value={vatRate} onChange={(e) => setVatRate(e.target.value)} />
        </Field>
        <Field label="Prix saisis">
          <select
            value={pricesAreTtc ? "ttc" : "ht"}
            onChange={(e) => setPricesAreTtc(e.target.value === "ttc")}
          >
            <option value="ttc">TTC</option>
            <option value="ht">Hors taxes</option>
          </select>
        </Field>
      </div>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <div className="modal-actions">
        <span />
        <Button type="button" disabled={busy} onClick={() => void saveVat()}>
          Enregistrer
        </Button>
      </div>
    </div>
  );
}
