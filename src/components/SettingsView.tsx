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
import { THEMES } from "@/lib/settings";
import { compressLogo } from "@/lib/image";
import { TEXT_SIZES } from "@/lib/textSize";
import type { CustomField, MarginMode, Product, Settings, TextSize, ThemeId } from "@/lib/types";

export function SettingsView() {
  const {
    settings, products, rows, movements, stats, parties, sales, reservations,
    restorationCosts, inventorySessions, inventoryCounts,
  } = useInventory();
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
          text: "L'import remplace toutes les données actuelles.",
          confirmLabel: "Remplacer",
          danger: true,
        }))
      ) {
        return;
      }
      await safetyBackup();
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
      await safetyBackup();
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
      await safetyBackup();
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
          <p className="eyebrow">Réglages</p>
          <h1>La boutique</h1>
        </div>
      </header>

      <section className="panel form-narrow">
        <div className="panel-head">
          <h2>Identité</h2>
        </div>
        {settings ? <IdentityForm settings={settings} onSaved={() => setMessage("Enregistré.")} /> : null}
      </section>

      <section className="panel form-narrow">
        <div className="panel-head">
          <h2>TVA et bon de vente</h2>
        </div>
        {settings ? <VatForm settings={settings} onSaved={() => setMessage("TVA enregistrée.")} /> : null}
      </section>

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

      <section className="panel">
        <div className="panel-head">
          <h2>Affichage</h2>
          <span>Taille du texte et prix visibles en boutique</span>
        </div>
        {settings ? <DisplayForm settings={settings} onMessage={setMessage} /> : null}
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

      <section className="panel">
        <div className="panel-head">
          <h2>Données</h2>
        </div>
        <div className="setting-grid">
          <article>
            <h3>Tout effacer</h3>
            <p>Remet Stockat à zéro sur cet ordinateur. Irréversible sans sauvegarde.</p>
            <Button variant="danger" onClick={() => void wipe()}>
              Tout effacer
            </Button>
          </article>
        </div>
      </section>

      {desktop ? (
        <section className="panel form-narrow">
          <div className="panel-head">
            <h2>Mises à jour</h2>
            <span>Version {process.env.NEXT_PUBLIC_APP_VERSION ?? ""}</span>
          </div>
          <UpdateCheck />
        </section>
      ) : null}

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
  const [shopLogo, setShopLogo] = useState(settings.shopLogo ?? "");
  const [logoOnLabels, setLogoOnLabels] = useState(Boolean(settings.logoOnLabels));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onLogo(file: File | undefined) {
    if (!file) return;
    try {
      setShopLogo(await compressLogo(file));
      setError("");
    } catch {
      setError("Impossible de lire cette image.");
    }
  }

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
        shopLogo,
        logoOnLabels,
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
        <Field label="Téléphone">
          <input type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Field label="SIRET">
          <input value={siret} onChange={(e) => setSiret(e.target.value)} />
        </Field>
      </div>
      <div className="field">
        <span className="field-label">Logo de votre boutique</span>
        <div className="logo-field">
          {shopLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shopLogo} alt="Logo de la boutique" className="logo-preview" />
          ) : (
            <span className="logo-placeholder">Pas de logo</span>
          )}
          <div className="page-actions">
            <label className="btn btn-secondary">
              {shopLogo ? "Changer le logo" : "Ajouter un logo"}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={(event) => {
                  void onLogo(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
            </label>
            {shopLogo ? (
              <Button type="button" variant="ghost" onClick={() => setShopLogo("")}>
                Retirer
              </Button>
            ) : null}
          </div>
        </div>
        <span className="field-hint">Imprimé en haut du bon de vente. Une image sur fond transparent (PNG) donne le meilleur rendu.</span>
      </div>
      {shopLogo ? (
        <label className="check-row">
          <input type="checkbox" checked={logoOnLabels} onChange={(e) => setLogoOnLabels(e.target.checked)} />
          <span>
            <strong>Mettre aussi le logo sur les étiquettes prix</strong>
            <small>Il remplace le nom de la boutique en haut de l&apos;étiquette.</small>
          </span>
        </label>
      ) : null}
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
  const [marginMode, setMarginMode] = useState<MarginMode>(marginModeOf(settings));
  const [vatExempt, setVatExempt] = useState(Boolean(settings.vatExempt));
  const [receiptFooter, setReceiptFooter] = useState(settings.receiptFooter ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function saveVat() {
    // Under the VAT franchise every sale is recorded at 0 % VAT.
    const n = vatExempt ? 0 : Number(vatRate.replace(",", "."));
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      setError("Le taux de TVA doit être compris entre 0 et 100.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await saveSettings({
        vatRate: n,
        pricesAreTtc: pricesAreTtc ? 1 : 0,
        marginMode,
        vatExempt,
        receiptFooter: receiptFooter.trim(),
      });
      onSaved();
    } catch {
      setError("Impossible d’enregistrer la TVA.");
      setBusy(false);
    }
  }

  return (
    <div className="form-stack padded">
      <label className="check-row">
        <input
          type="checkbox"
          checked={vatExempt}
          onChange={(e) => {
            setVatExempt(e.target.checked);
            if (e.target.checked) setVatRate("0");
          }}
        />
        <span>
          <strong>Je ne facture pas la TVA</strong> (micro-entreprise, franchise en base)
          <small>Le bon de vente portera la mention « TVA non applicable, article 293 B du CGI ».</small>
        </span>
      </label>
      <div className="two-col">
        <Field label="Taux de TVA (%)" hint="Utilisé pour le CA HT / TTC et le bon de vente.">
          <input inputMode="decimal" value={vatRate} disabled={vatExempt} onChange={(e) => setVatRate(e.target.value)} />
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
      <Field
        label="Marge mise en avant"
        hint={`${MARGIN_MODES.find((item) => item.id === marginMode)?.hint ?? ""} Les trois marges restent visibles sur la page Chiffre d'affaires.`}
      >
        <select value={marginMode} onChange={(e) => setMarginMode(e.target.value as MarginMode)}>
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
        />
      </Field>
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
      <ul className="category-list">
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
