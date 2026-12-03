"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Field } from "@/components/ui";
import { confirmAction } from "@/components/ConfirmHost";
import { useInventory } from "@/hooks/useInventory";
import { exportBackup, importBackup, resetAll } from "@/lib/backup";
import { buildWorkbookXml, saveExcelFile, saveTextFile } from "@/lib/excel";
import { formatDate } from "@/lib/format";
import { importArticles, parseArticleFile } from "@/lib/importExcel";
import { bumpInventory, db, saveSettings } from "@/lib/db";
import { categoryList, cleanCategory, MAX_CATEGORY_LENGTH } from "@/lib/categories";
import { newId, nowIso } from "@/lib/format";
import { MARGIN_MODES, marginModeOf } from "@/lib/margin";
import { MAX_CUSTOM_FIELDS } from "@/lib/customFields";
import { DEFAULT_DORMANT_DAYS } from "@/lib/stock";
import { useUpdateState } from "@/hooks/useUpdateState";
import { updateBanner, updateStatusText } from "@/lib/updates";
import { isDesktop, type BackupInfo } from "@/lib/desktop";
import { archiveReceipts } from "@/lib/receiptsArchiveStore";
import { archiveRegister } from "@/lib/registerArchiveStore";
import { THEMES } from "@/lib/settings";
import { applyTheme, beginLocalThemeChoice, endLocalThemeChoice } from "@/lib/applyTheme";
import { DEFAULT_CUSTOM_COLORS, validCustomColors, type CustomColors } from "@/lib/customTheme";
import {
  loadLabelOptions,
  sanitizeLabelOptions,
  SHEET_PRESETS,
  storeLabelOptions,
  type LabelOptions,
  type SheetPresetId,
} from "@/lib/labels";
import { compressLogo } from "@/lib/image";
import { TEXT_SIZES } from "@/lib/textSize";
import type { CustomField, MarginMode, Product, Settings, TextSize, ThemeId } from "@/lib/types";

type SettingsTab = "boutique" | "articles" | "apparence" | "sauvegardes" | "maj";

/** Settings are split into tabs so each one fits on screen. */
const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: "boutique", label: "Boutique et bon de vente" },
  { id: "articles", label: "Articles et étiquettes" },
  { id: "apparence", label: "Apparence" },
  { id: "sauvegardes", label: "Sauvegardes" },
  { id: "maj", label: "Mises à jour" },
];

export function SettingsView() {
  const {
    settings, products, rows, movements, stats, parties, sales, reservations,
    restorationCosts, inventorySessions, inventoryCounts,
  } = useInventory();
  const [message, setMessage] = useState("");
  const [tab, setTab] = useState<SettingsTab>("boutique");
  const jsonRef = useRef<HTMLInputElement>(null);
  const excelRef = useRef<HTMLInputElement>(null);
  const [backupInfo, setBackupInfo] = useState<BackupInfo | null>(null);
  const [desktop] = useState(isDesktop);

  useEffect(() => {
    if (!window.stockat?.getBackupInfo) return;
    void window.stockat.getBackupInfo().then(setBackupInfo).catch(() => setMessage("Impossible de lire l’état des sauvegardes."));
  }, []);

  async function excel() {
    const xml = buildWorkbookXml(rows, movements, stats, settings, {
      parties,
      sales,
      reservations,
      restorationCosts,
      inventorySessions,
      inventoryCounts,
    });
    const stamp = formatDate(new Date().toISOString()).replaceAll("/", "-");
    await saveExcelFile(xml, `stockat-${stamp}.xls`);
    setMessage("Classeur enregistré.");
  }

  async function backup() {
    const data = await exportBackup();
    const stamp = formatDate(new Date().toISOString()).replaceAll("/", "-");
    await saveTextFile(
      JSON.stringify(data, null, 2),
      `stockat-sauvegarde-${stamp}.json`,
      "application/json",
    );
    setMessage("Sauvegarde exportée.");
  }

  /**
   * Copy of the current data taken before a restore or an erase. Without the
   * photos, like the automatic backups: they are kept as files beside it (an
   * embedded copy could exceed the 100 MB limit and block the restore). The
   * purchase register and the receipts book are also archived, since they must never vanish.
   */
  async function safetyBackup(reason: "avant-effacement" | "avant-restauration") {
    await archiveRegister(reason);
    await archiveReceipts(reason);
    const data = await exportBackup({ photos: !window.stockat?.saveBackup });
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
          text: "L'import remplace toutes les données actuelles.",
          confirmLabel: "Remplacer",
          danger: true,
        }))
      ) {
        return;
      }
      await safetyBackup("avant-restauration");
      await importBackup(parsed);
      setMessage("Sauvegarde restaurée. Une copie de sécurité des anciennes données a été créée.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Impossible de restaurer ce fichier.");
    } finally {
      if (jsonRef.current) jsonRef.current.value = "";
    }
  }

  async function restoreLatest() {
    if (!window.stockat?.readLatestBackup) return;
    try {
      const raw = await window.stockat.readLatestBackup();
      const data: unknown = JSON.parse(raw);
      const accepted = await confirmAction({
        title: "Restaurer la dernière sauvegarde automatique",
        text: `Stockat va d’abord conserver une copie des données actuelles, puis restaurer ${backupInfo?.lastAt ? `la sauvegarde du ${formatDate(backupInfo.lastAt)}` : "la dernière copie disponible"}.`,
        confirmLabel: "Restaurer",
        danger: true,
      });
      if (!accepted) return;
      await safetyBackup("avant-restauration");
      await importBackup(data);
      setMessage("Dernière sauvegarde restaurée. Les anciennes données ont été conservées.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Aucune sauvegarde automatique valide n’a été trouvée.");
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
      setMessage(`${result.created} créé${result.created > 1 ? "s" : ""}, ${result.updated} mis à jour.`);
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Fichier CSV ou XML illisible.");
    } finally {
      if (excelRef.current) excelRef.current.value = "";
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
        title: "Dernière confirmation",
        text: "Catalogue, journal et chiffres seront effacés.",
        confirmLabel: "Tout effacer",
        danger: true,
      }))
    ) {
      return;
    }
    try {
      await safetyBackup("avant-effacement");
      await resetAll();
      setMessage("Registre vidé. Une sauvegarde de sécurité a été créée.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Impossible de tout effacer.");
    }
  }

  async function chooseExtraDir() {
    const dir = await window.stockat?.chooseBackupDir();
    if (dir) {
      setBackupInfo((await window.stockat?.getBackupInfo()) ?? null);
      setMessage("Dossier externe enregistré. Une copie y sera déposée à chaque sauvegarde.");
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
          <p className="eyebrow">{settings?.businessName || "Stockat"}</p>
          <h1>Réglages</h1>
        </div>
      </header>

      <nav className="settings-tabs" role="tablist" aria-label="Rubriques des réglages">
        {SETTINGS_TABS.filter((item) => item.id !== "maj" || desktop).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={tab === item.id ? "on" : ""}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {tab === "boutique" ? (
        <div className="settings-grid">
      <section className="panel form-narrow">
        <div className="panel-head">
          <h2>Identité</h2>
        </div>
        {settings ? <IdentityForm settings={settings} onSaved={setMessage} /> : null}
      </section>
      <section className="panel form-narrow">
        <div className="panel-head">
          <h2>TVA et bon de vente</h2>
        </div>
        {settings ? <VatForm settings={settings} onSaved={setMessage} /> : null}
      </section>
        </div>
      ) : null}

      {tab === "articles" ? (
        <div className="settings-grid">
      <section className="panel form-narrow">
        <div className="panel-head">
          <h2>Catégories</h2>
          <span>Ajoutez, renommez ou retirez vos catégories</span>
        </div>
        {settings ? <CategoriesForm settings={settings} products={products} onMessage={setMessage} /> : null}
      </section>
      <section className="panel form-narrow">
        <div className="panel-head">
          <h2>Fiches articles</h2>
          <span>Champs en plus et stock dormant</span>
        </div>
        {settings ? <ArticleSettingsForm settings={settings} onMessage={setMessage} /> : null}
      </section>
      <section className="panel form-narrow">
        <div className="panel-head">
          <h2>Étiquettes prix</h2>
          <span>Format et contenu proposés par défaut</span>
        </div>
        <LabelDefaultsForm onMessage={setMessage} />
      </section>
        </div>
      ) : null}

      {tab === "apparence" ? (
        <div className="settings-grid">
      <section className="panel">
        <div className="panel-head">
          <h2>Affichage</h2>
          <span>Taille du texte et prix visibles en boutique</span>
        </div>
        {settings ? <DisplayForm settings={settings} onMessage={setMessage} /> : null}
      </section>
      <section className="panel span-all">
        <div className="panel-head">
          <h2>Couleurs</h2>
          <span>Thèmes conçus pour rester lisibles</span>
        </div>
        {settings ? (
          <ThemeForm settings={settings} onSaved={() => setMessage("Thème enregistré.")} />
        ) : null}
      </section>
        </div>
      ) : null}

      {tab === "sauvegardes" ? (
        <div className="settings-grid">
      <section className="panel span-all">
        <div className="panel-head">
          <h2>Export, import et sauvegarde</h2>
        </div>
        <div className="setting-grid">
          <article>
            <h3>Classeur Excel</h3>
            <p>
              Articles, journal, ventes, réservations, restauration et tableau de bord. Pour importer, utilisez le classeur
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
            <h3>Sauvegarde complète</h3>
            <p>
              Fichier JSON avec toutes vos données, photos comprises. Restaure l'ensemble. Dans l'application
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
                <p className="muted">Dernière copie : {formatDate(backupInfo.lastAt)}</p>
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
                {backupInfo?.lastPath ? (
                  <Button variant="ghost" onClick={() => void restoreLatest()}>
                    Restaurer la dernière copie
                  </Button>
                ) : null}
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
      <details className="danger-zone span-all">
        <summary>Zone sensible</summary>
        <div className="setting-grid">
          <article>
            <h3>Tout effacer</h3>
            <p>Remet Stockat à zéro sur cet ordinateur : catalogue, journal et chiffres. Une sauvegarde de sécurité est faite avant.</p>
            <Button variant="danger" onClick={() => void wipe()}>
              Tout effacer
            </Button>
          </article>
        </div>
      </details>
        </div>
      ) : null}

      {tab === "maj" ? (
        <div className="settings-grid">
      {desktop ? (
        <section className="panel form-narrow">
          <div className="panel-head">
            <h2>Mises à jour</h2>
            <span>Version {process.env.NEXT_PUBLIC_APP_VERSION ?? ""}</span>
          </div>
          <UpdateCheck />
        </section>
      ) : null}
        </div>
      ) : null}

      {message ? <p className="toast" role="status" aria-live="polite">{message}</p> : null}

      <p className="footnote">
        Stockat {process.env.NEXT_PUBLIC_APP_VERSION ?? ""} · Vos données restent sur cet ordinateur. Les mises à jour du logiciel ne touchent pas à vos données.
      </p>
    </div>
  );
}

const PALETTE_FIELDS: { key: keyof CustomColors; label: string }[] = [
  { key: "primary", label: "Boutons principaux (Vendre)" },
  { key: "second", label: "Boutons secondaires et menu" },
  { key: "paper", label: "Fond de l’écran" },
];

/**
 * Colour themes. The page changes colour at once on click (applyTheme), then the
 * choice is saved in the background: no card is disabled while saving, so quick
 * clicks no longer make the cards flash, and saves run one after the other so
 * the last click always wins.
 */
function ThemeForm({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const [theme, setTheme] = useState<ThemeId>(settings.theme);
  const savedColors = validCustomColors(settings.customColors);
  const [colors, setColors] = useState<CustomColors>(savedColors ?? DEFAULT_CUSTOM_COLORS);
  const [error, setError] = useState("");
  const queue = useRef<Promise<void>>(Promise.resolve());
  const colorTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(colorTimer.current), []);

  function save(patch: Partial<Settings>) {
    beginLocalThemeChoice();
    queue.current = queue.current.then(async () => {
      try {
        await saveSettings(patch);
        setError("");
        onSaved();
      } catch {
        setError("Impossible d’enregistrer ce thème.");
      } finally {
        endLocalThemeChoice();
      }
    });
  }

  function selectTheme(next: ThemeId) {
    setTheme(next);
    applyTheme(next, colors);
    // The palette is stored the first time "Ma palette" is chosen, so it exists in backups.
    save(next === "perso" && !savedColors ? { theme: next, customColors: colors } : { theme: next });
  }

  function changeColor(key: keyof CustomColors, value: string) {
    const next = { ...colors, [key]: value };
    setColors(next);
    applyTheme("perso", next);
    // The colour picker fires on every move of the mouse: save once it settles.
    window.clearTimeout(colorTimer.current);
    colorTimer.current = window.setTimeout(() => save({ theme: "perso", customColors: next }), 400);
  }

  const persoSelected = theme === "perso";

  return (
    <div className="theme-grid padded" role="radiogroup" aria-label="Thème de couleurs">
      {THEMES.map((item) => (
        <button
          key={item.id}
          type="button"
          className={`theme-choice theme-${item.id} ${theme === item.id ? "selected" : ""}`}
          role="radio"
          aria-checked={theme === item.id}
          onClick={() => selectTheme(item.id)}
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
      <button
        type="button"
        className={`theme-choice theme-perso ${savedColors || persoSelected ? "" : "empty"} ${persoSelected ? "selected" : ""}`}
        role="radio"
        aria-checked={persoSelected}
        onClick={() => selectTheme("perso")}
      >
        <span className="theme-swatches" aria-hidden="true">
          {savedColors || persoSelected ? (
            <>
              <i style={{ background: colors.primary }} />
              <i style={{ background: colors.second }} />
              <i style={{ background: colors.paper }} />
            </>
          ) : (
            <span className="theme-perso-plus">+</span>
          )}
        </span>
        <strong>Ma palette</strong>
        <small>{savedColors ? "Vos propres couleurs" : "Créer ma palette de couleurs"}</small>
      </button>
      {persoSelected ? (
        <div className="palette-editor">
          {PALETTE_FIELDS.map((field) => (
            <label key={field.key}>
              <input type="color" value={colors[field.key]} onChange={(event) => changeColor(field.key, event.target.value)} />
              {field.label}
            </label>
          ))}
          <small>Cliquez sur un rond pour choisir la couleur. Si une couleur est trop claire pour y lire du texte blanc, Stockat la fonce un peu.</small>
        </div>
      ) : null}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
    </div>
  );
}

/**
 * Saves one or more settings right away and reports it: settings save on their own
 * (on leaving a field, or on a click), so nothing is lost by forgetting a button.
 */
function useSettingsSaver(onSaved: (message: string) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(partial: Partial<Settings>, message = "Enregistré.") {
    setBusy(true);
    setError("");
    try {
      await saveSettings(partial);
      onSaved(message);
    } catch {
      setError("Impossible d’enregistrer ce réglage. Réessayez.");
    } finally {
      setBusy(false);
    }
  }
  return { save, busy, error, setError };
}

function IdentityForm({ settings, onSaved }: { settings: Settings; onSaved: (message: string) => void }) {
  const [businessName, setBusinessName] = useState(settings.businessName);
  const [ownerName, setOwnerName] = useState(settings.ownerName);
  const [address, setAddress] = useState(settings.address ?? "");
  const [phone, setPhone] = useState(settings.phone ?? "");
  const [siret, setSiret] = useState(settings.siret ?? "");
  const { save, busy, error, setError } = useSettingsSaver(onSaved);

  /** Saves a text field when the user leaves it, only if it changed. */
  function saveText(key: "businessName" | "ownerName" | "address" | "phone" | "siret", value: string) {
    const clean = value.trim();
    if (key === "businessName" && !clean) {
      setError("Le nom de la boutique est obligatoire.");
      return;
    }
    if (clean === (settings[key] ?? "")) return;
    void save({ [key]: clean });
  }

  async function onLogo(file: File | undefined) {
    if (!file) return;
    try {
      await save({ shopLogo: await compressLogo(file) }, "Logo enregistré.");
    } catch {
      setError("Impossible de lire cette image.");
    }
  }

  return (
    <div className="form-stack padded">
      <Field label="Nom de la boutique">
        <input
          value={businessName}
          onChange={(e) => setBusinessName(e.target.value)}
          onBlur={() => saveText("businessName", businessName)}
          placeholder="Atelier Dupont"
          required
        />
      </Field>
      <Field label="Votre nom">
        <input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} onBlur={() => saveText("ownerName", ownerName)} />
      </Field>
      <Field label="Adresse">
        <textarea rows={2} value={address} onChange={(e) => setAddress(e.target.value)} onBlur={() => saveText("address", address)} />
      </Field>
      <div className="two-col">
        <Field label="Téléphone">
          <input
            type="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            onBlur={() => saveText("phone", phone)}
          />
        </Field>
        <Field label="SIRET">
          <input value={siret} onChange={(e) => setSiret(e.target.value)} onBlur={() => saveText("siret", siret)} />
        </Field>
      </div>
      <div className="field">
        <span className="field-label">Logo de votre boutique</span>
        <div className="logo-field">
          {settings.shopLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={settings.shopLogo} alt="Logo de la boutique" className="logo-preview" />
          ) : (
            <span className="logo-placeholder">Pas de logo</span>
          )}
          <div className="page-actions">
            <label className="btn btn-secondary">
              {settings.shopLogo ? "Changer le logo" : "Ajouter un logo"}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                disabled={busy}
                onChange={(event) => {
                  void onLogo(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
            </label>
            {settings.shopLogo ? (
              <Button type="button" variant="ghost" disabled={busy} onClick={() => void save({ shopLogo: "" }, "Logo retiré.")}>
                Retirer
              </Button>
            ) : null}
          </div>
        </div>
        <span className="field-hint">Imprimé en haut du bon de vente. Une image sur fond transparent (PNG) donne le meilleur rendu.</span>
      </div>
      {settings.shopLogo ? (
        <label className="check-row">
          <input
            type="checkbox"
            checked={Boolean(settings.logoOnLabels)}
            disabled={busy}
            onChange={(e) => void save({ logoOnLabels: e.target.checked })}
          />
          <span>
            <strong>Mettre aussi le logo sur les étiquettes prix</strong>
            <small>Il remplace le nom de la boutique en haut de l&apos;étiquette.</small>
          </span>
        </label>
      ) : null}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <p className="autosave-hint">Chaque changement est enregistré automatiquement.</p>
    </div>
  );
}

function VatForm({ settings, onSaved }: { settings: Settings; onSaved: (message: string) => void }) {
  const [vatRate, setVatRate] = useState(String(settings.vatRate ?? 20));
  const [receiptFooter, setReceiptFooter] = useState(settings.receiptFooter ?? "");
  const { save, busy, error, setError } = useSettingsSaver(onSaved);
  const marginMode = marginModeOf(settings);
  const vatExempt = Boolean(settings.vatExempt);
  const marginScheme = !vatExempt && Boolean(settings.vatMarginScheme);

  function saveRate() {
    const n = Number(vatRate.replace(",", "."));
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      setError("Le taux de TVA doit être compris entre 0 et 100.");
      return;
    }
    if (n !== settings.vatRate) void save({ vatRate: n }, "Taux de TVA enregistré.");
  }

  return (
    <div className="form-stack padded">
      <label className="check-row">
        <input
          type="checkbox"
          checked={vatExempt}
          disabled={busy}
          onChange={(e) => {
            // Under the VAT franchise every sale is recorded at 0 % VAT.
            if (e.target.checked) setVatRate("0");
            void save(
              // The two schemes exclude each other: the franchise wins.
              e.target.checked ? { vatExempt: true, vatRate: 0, vatMarginScheme: false } : { vatExempt: false },
              e.target.checked ? "Franchise de TVA enregistrée." : "TVA réactivée : indiquez votre taux.",
            );
          }}
        />
        <span>
          <strong>Je ne facture pas la TVA</strong> (micro-entreprise, franchise en base)
          <small>Le bon de vente portera la mention « TVA non applicable, article 293 B du CGI ».</small>
        </span>
      </label>
      <label className="check-row">
        <input
          type="checkbox"
          checked={marginScheme}
          disabled={busy || vatExempt}
          onChange={(e) =>
            void save(
              // This scheme also sets how margins are read (net of the VAT due on the margin).
              e.target.checked ? { vatMarginScheme: true, marginMode: "tva-marge" } : { vatMarginScheme: false },
              e.target.checked ? "Régime de la TVA sur la marge enregistré." : "Régime de la TVA sur la marge retiré.",
            )
          }
        />
        <span>
          <strong>Je vends des biens d’occasion avec la TVA sur la marge</strong> (régime des biens d’occasion)
          <small>
            Le bon de vente n’affichera pas de TVA et portera la mention « Régime particulier – Biens d’occasion ».
            Les marges seront calculées nettes de la TVA due sur la marge.
          </small>
        </span>
      </label>
      <label className="check-row">
        <input
          type="checkbox"
          checked={Boolean(settings.closeDays)}
          disabled={busy}
          onChange={(e) =>
            void save(
              { closeDays: e.target.checked },
              e.target.checked ? "Les journées de plus de 7 jours seront figées." : "Les journées ne sont plus figées.",
            )
          }
        />
        <span>
          <strong>Figer les journées de plus de 7 jours</strong> (livre des recettes)
          <small>
            Les ventes de plus de 7 jours ne peuvent plus être modifiées ni ajoutées à leur date : une vente saisie en
            retard est comptée aujourd’hui. Utile pour un livre des recettes fiable. Si vous désactivez, les journées
            déjà clôturées gardent leur clôture mais peuvent de nouveau être modifiées ; le livre signalera alors
            tout écart.
          </small>
        </span>
      </label>
      <label className="check-row">
        <input
          type="checkbox"
          checked={Boolean(settings.consignment)}
          disabled={busy}
          onChange={(e) =>
            void save(
              { consignment: e.target.checked },
              e.target.checked ? "Le dépôt-vente est activé." : "Le dépôt-vente est masqué.",
            )
          }
        />
        <span>
          <strong>Dépôt-vente</strong>
          <small>
            Ajoute l’onglet « Dépôt-vente » : vendre des meubles confiés par des particuliers, garder une commission et
            suivre ce qui leur est dû. Seule la commission compte dans le chiffre d’affaires.
          </small>
        </span>
      </label>
      <div className="two-col">
        <Field label="Taux de TVA (%)" hint="Utilisé pour le CA HT / TTC et le bon de vente.">
          <input inputMode="decimal" value={vatRate} disabled={vatExempt || busy} onChange={(e) => setVatRate(e.target.value)} onBlur={saveRate} />
        </Field>
        <Field label="Prix saisis">
          <select
            value={settings.pricesAreTtc === 0 ? "ht" : "ttc"}
            disabled={busy}
            onChange={(e) => void save({ pricesAreTtc: e.target.value === "ttc" ? 1 : 0 })}
          >
            <option value="ttc">TTC</option>
            <option value="ht">Hors taxes</option>
          </select>
        </Field>
      </div>
      <Field
        label="Marge mise en avant"
        hint={`${MARGIN_MODES.find((item) => item.id === marginMode)?.hint ?? ""} Les trois marges restent visibles sur la page Chiffre d'affaires.`}
      >
        <select value={marginMode} disabled={busy} onChange={(e) => void save({ marginMode: e.target.value as MarginMode })}>
          {MARGIN_MODES.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Texte en bas du bon de vente" hint="Conditions, garantie, coordonnées bancaires… Laissez vide si inutile.">
        <textarea
          rows={3}
          maxLength={600}
          value={receiptFooter}
          placeholder="Ex. : Meubles anciens vendus en l'état. Garantie 3 mois sur la restauration."
          onChange={(e) => setReceiptFooter(e.target.value)}
          onBlur={() => {
            if (receiptFooter.trim() !== (settings.receiptFooter ?? "")) void save({ receiptFooter: receiptFooter.trim() });
          }}
        />
      </Field>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <p className="autosave-hint">Chaque changement est enregistré automatiquement.</p>
    </div>
  );
}

/** Default label paper and content, used each time the label window opens. */
function LabelDefaultsForm({ onMessage }: { onMessage: (message: string) => void }) {
  const [options, setOptions] = useState<LabelOptions>(loadLabelOptions);
  function patch(next: Partial<LabelOptions>) {
    const merged = sanitizeLabelOptions({ ...options, ...next });
    setOptions(merged);
    storeLabelOptions(merged);
    onMessage("Réglage des étiquettes enregistré.");
  }
  return (
    <div className="form-stack padded">
      <div className="two-col">
        <Field label="Papier">
          <select value={options.mode} onChange={(e) => patch({ mode: e.target.value === "rouleau" ? "rouleau" : "planche" })}>
            <option value="planche">Feuille A4 d&apos;étiquettes</option>
            <option value="rouleau">Rouleau (imprimante d&apos;étiquettes)</option>
          </select>
        </Field>
        {options.mode === "planche" ? (
          <Field label="Taille des étiquettes">
            <select value={options.preset} onChange={(e) => patch({ preset: e.target.value as SheetPresetId })}>
              {SHEET_PRESETS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <div className="two-col">
            <Field label="Largeur (mm)">
              <input type="number" min={15} max={200} value={options.rollWidth} onChange={(e) => patch({ rollWidth: Number(e.target.value) })} />
            </Field>
            <Field label="Hauteur (mm)">
              <input type="number" min={10} max={200} value={options.rollHeight} onChange={(e) => patch({ rollHeight: Number(e.target.value) })} />
            </Field>
          </div>
        )}
      </div>
      <div className="check-grid">
        {(
          [
            ["showShop", "Nom ou logo de la boutique"],
            ["showDetails", "Matière, époque, style"],
            ["showDimensions", "Dimensions"],
            ["showDescription", "Description"],
            ["showPrice", "Prix (TTC)"],
            ["showReference", "Référence"],
            ["showFrame", "Cadre décoratif"],
            ["showBarcode", "Code-barres (avec une douchette)"],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="check-row">
            <input type="checkbox" checked={options[key]} onChange={(e) => patch({ [key]: e.target.checked })} />
            <span>{label}</span>
          </label>
        ))}
      </div>
      <p className="autosave-hint">Ces choix sont repris à chaque impression ; vous pouvez toujours les changer au moment d&apos;imprimer.</p>
    </div>
  );
}

const FALLBACK_CATEGORY = "Autre";

function CategoriesForm({
  settings,
  products,
  onMessage,
}: {
  settings: Settings;
  products: Product[];
  onMessage: (message: string) => void;
}) {
  const list = categoryList(settings, products);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const countOf = (name: string) => products.filter((item) => item.category === name).length;
  const sameName = (a: string, b: string) => a.toLocaleLowerCase("fr") === b.toLocaleLowerCase("fr");

  async function run(task: () => Promise<string>) {
    setBusy(true);
    setError("");
    try {
      onMessage(await task());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de modifier les catégories.");
    } finally {
      setBusy(false);
    }
  }

  async function moveProducts(from: string, to: string) {
    const updatedAt = nowIso();
    await db.products.where("category").equals(from).modify({ category: to, updatedAt });
    bumpInventory();
  }

  function add() {
    const name = cleanCategory(draft);
    if (!name) return setError("Donnez un nom à la catégorie.");
    if (list.some((item) => sameName(item, name))) return setError(`« ${name} » existe déjà.`);
    void run(async () => {
      await saveSettings({ categories: [...list, name] });
      setDraft("");
      return `Catégorie « ${name} » ajoutée.`;
    });
  }

  function rename(from: string) {
    const to = cleanCategory(editValue);
    if (!to) return setError("Donnez un nom à la catégorie.");
    if (to === from) return setEditing(null);
    const merged = list.find((item) => item !== from && sameName(item, to));
    void run(async () => {
      const count = countOf(from);
      if (
        merged &&
        !(await confirmAction({
          title: "Fusionner les catégories",
          text: `« ${merged} » existe déjà. Les articles de « ${from} » (${count}) y seront rangés.`,
          confirmLabel: "Fusionner",
        }))
      ) {
        return "Renommage annulé.";
      }
      const target = merged ?? to;
      await moveProducts(from, target);
      const next = merged
        ? list.filter((item) => item !== from)
        : list.map((item) => (item === from ? target : item));
      await saveSettings({ categories: next });
      setEditing(null);
      return `« ${from} » devient « ${target} » (${count} article${count > 1 ? "s" : ""} mis à jour).`;
    });
  }

  function remove(name: string) {
    void run(async () => {
      const count = countOf(name);
      if (
        count > 0 &&
        !(await confirmAction({
          title: "Retirer la catégorie",
          text: `${count} article${count > 1 ? "s" : ""} dans « ${name} ». ${count > 1 ? "Ils passeront" : "Il passera"} dans « ${FALLBACK_CATEGORY} ».`,
          confirmLabel: "Retirer",
          danger: true,
        }))
      ) {
        return "Suppression annulée.";
      }
      if (count > 0) await moveProducts(name, FALLBACK_CATEGORY);
      const next = list.filter((item) => item !== name);
      if (!next.includes(FALLBACK_CATEGORY)) next.push(FALLBACK_CATEGORY);
      await saveSettings({ categories: next });
      return `Catégorie « ${name} » retirée.`;
    });
  }

  function move(name: string, step: -1 | 1) {
    const index = list.indexOf(name);
    const target = index + step;
    if (index < 0 || target < 0 || target >= list.length) return;
    const next = [...list];
    [next[index], next[target]] = [next[target], next[index]];
    void run(async () => {
      await saveSettings({ categories: next });
      return "Ordre des catégories enregistré.";
    });
  }

  return (
    <div className="form-stack padded">
      <ul className="category-list compact">
        {list.map((name, index) => {
          const count = countOf(name);
          return (
            <li key={name}>
              {editing === name ? (
                <input
                  autoFocus
                  value={editValue}
                  maxLength={MAX_CATEGORY_LENGTH}
                  aria-label={`Nouveau nom pour ${name}`}
                  onChange={(event) => setEditValue(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") rename(name);
                    if (event.key === "Escape") setEditing(null);
                  }}
                />
              ) : (
                <span className="category-name">
                  {name}
                  <small>
                    {count} article{count > 1 ? "s" : ""}
                  </small>
                </span>
              )}
              <span className="category-actions">
                {editing === name ? (
                  <>
                    <Button type="button" variant="secondary" disabled={busy} onClick={() => rename(name)}>
                      Valider
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                      Annuler
                    </Button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="icon-btn"
                      disabled={busy || index === 0}
                      aria-label={`Monter ${name}`}
                      onClick={() => move(name, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      disabled={busy || index === list.length - 1}
                      aria-label={`Descendre ${name}`}
                      onClick={() => move(name, 1)}
                    >
                      ↓
                    </button>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        setEditing(name);
                        setEditValue(name);
                        setError("");
                      }}
                    >
                      Renommer
                    </Button>
                    {name !== FALLBACK_CATEGORY ? (
                      <Button type="button" variant="ghost" disabled={busy} onClick={() => remove(name)}>
                        Retirer
                      </Button>
                    ) : null}
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="category-add">
        <input
          value={draft}
          maxLength={MAX_CATEGORY_LENGTH}
          placeholder="Nouvelle catégorie (ex. Vaisselier, Enfant, Jardin)"
          aria-label="Nouvelle catégorie"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") add();
          }}
        />
        <Button type="button" disabled={busy} onClick={add}>
          Ajouter
        </Button>
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function ArticleSettingsForm({ settings, onMessage }: { settings: Settings; onMessage: (message: string) => void }) {
  const [fields, setFields] = useState<CustomField[]>(settings.customFields ?? []);
  const [draft, setDraft] = useState("");
  const [days, setDays] = useState(String(settings.dormantDays ?? DEFAULT_DORMANT_DAYS));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(next: CustomField[], dormant = days) {
    const n = Number(dormant);
    if (!Number.isSafeInteger(n) || n < 7 || n > 3650) {
      setError("Le stock dormant doit être compris entre 7 et 3650 jours.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await saveSettings({ customFields: next, dormantDays: n });
      setFields(next);
      onMessage("Réglages des fiches enregistrés.");
    } catch {
      setError("Impossible d’enregistrer.");
    } finally {
      setBusy(false);
    }
  }

  function add() {
    const label = draft.replace(/\s+/g, " ").trim().slice(0, 40);
    if (!label) return setError("Donnez un nom au champ.");
    if (fields.some((field) => field.label.toLocaleLowerCase("fr") === label.toLocaleLowerCase("fr"))) {
      return setError(`« ${label} » existe déjà.`);
    }
    if (fields.length >= MAX_CUSTOM_FIELDS) return setError(`${MAX_CUSTOM_FIELDS} champs maximum.`);
    setDraft("");
    void save([...fields, { id: newId(), label, onLabel: true }]);
  }

  return (
    <div className="form-stack padded">
      <p className="muted">
        Ajoutez les informations que vous notez sur chaque meuble (dimensions, matière, époque, état...). Elles
        apparaissent dans la fiche article et, si vous le souhaitez, sur les étiquettes.
      </p>
      {fields.length ? (
        <ul className="category-list">
          {fields.map((field) => (
            <li key={field.id}>
              <span className="category-name">{field.label}</span>
              <span className="category-actions">
                <label className="check-inline">
                  <input
                    type="checkbox"
                    checked={field.onLabel !== false}
                    disabled={busy}
                    onChange={(e) =>
                      void save(fields.map((item) => (item.id === field.id ? { ...item, onLabel: e.target.checked } : item)))
                    }
                  />
                  Sur l&apos;étiquette
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={async () => {
                    if (
                      await confirmAction({
                        title: "Retirer ce champ",
                        text: `« ${field.label} » ne sera plus affiché. Les valeurs déjà saisies sont gardées et reviendront si vous recréez le champ.`,
                        confirmLabel: "Retirer",
                      })
                    ) {
                      void save(fields.filter((item) => item.id !== field.id));
                    }
                  }}
                >
                  Retirer
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="category-add">
        <input
          value={draft}
          maxLength={40}
          placeholder="Nouveau champ (ex. Dimensions, Matière, Époque)"
          aria-label="Nouveau champ"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
          }}
        />
        <Button type="button" disabled={busy} onClick={add}>
          Ajouter
        </Button>
      </div>
      <Field label="Stock dormant après (jours)" hint="Une pièce en stock depuis plus longtemps est signalée sur le tableau de bord.">
        <input
          type="number"
          min={7}
          max={3650}
          value={days}
          onChange={(e) => setDays(e.target.value)}
          onBlur={() => Number(days) !== (settings.dormantDays ?? DEFAULT_DORMANT_DAYS) && void save(fields, days)}
        />
      </Field>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function UpdateCheck() {
  const [state, setState] = useUpdateState();
  const banner = updateBanner(state);
  return (
    <div className="form-stack padded">
      <p>{updateStatusText(state)}</p>
      {banner?.percent != null ? (
        <span className="update-progress" aria-hidden="true">
          <span style={{ width: `${banner.percent}%` }} />
        </span>
      ) : null}
      <div className="page-actions">
        <Button
          type="button"
          variant="secondary"
          disabled={!state || state.status === "checking" || state.status === "downloading" || state.status === "unsupported"}
          onClick={() => void window.stockat?.checkForUpdate?.().then(setState)}
        >
          Rechercher une mise à jour
        </Button>
        {state?.status === "ready" ? (
          <Button type="button" onClick={() => void window.stockat?.installUpdate?.()}>
            Installer maintenant
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** Text size and shop mode, saved as soon as they are changed (like the colour theme). */
function DisplayForm({ settings, onMessage }: { settings: Settings; onMessage: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  async function save(partial: Partial<Settings>, message: string) {
    setBusy(true);
    try {
      await saveSettings(partial);
      onMessage(message);
    } catch {
      onMessage("Impossible d’enregistrer ce réglage.");
    } finally {
      setBusy(false);
    }
  }
  const current = settings.textSize ?? "normal";
  return (
    <div className="form-stack padded">
      <div className="field">
        <span className="field-label">Taille du texte</span>
        <div className="segmented text-size-choice" role="radiogroup" aria-label="Taille du texte">
          {TEXT_SIZES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={current === item.id}
              className={current === item.id ? "on" : ""}
              disabled={busy}
              style={{ fontSize: `${item.factor}em` }}
              onClick={() => void save({ textSize: item.id as TextSize }, `Taille du texte : ${item.label.toLowerCase()}.`)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="field-hint">Agrandit tout Stockat, menus et boutons compris.</span>
      </div>
      <label className="check-row">
        <input
          type="checkbox"
          checked={Boolean(settings.hidePurchasePrices)}
          disabled={busy}
          onChange={(e) =>
            void save(
              { hidePurchasePrices: e.target.checked },
              e.target.checked ? "Prix d’achat masqués en boutique." : "Prix d’achat affichés.",
            )
          }
        />
        <span>
          <strong>Masquer les prix d&apos;achat et les marges</strong> sur la page Articles et le tableau de bord
          <small>Utile si vos clients peuvent voir l&apos;écran. Les prix restent visibles dans la fiche de chaque article.</small>
        </span>
      </label>
    </div>
  );
}
