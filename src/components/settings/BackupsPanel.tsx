"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { confirmAction } from "@/components/ConfirmHost";
import { ExternalCopyDialog } from "@/components/ExternalCopy";
import { useInventory } from "@/hooks/useInventory";
import { exportBackup, importBackup, resetAll, syncDesktopPhotos, validateBackup } from "@/lib/backup";
import { isLanClient, lanDownloadBackup } from "@/lib/lanClient";
import { buildWorkbookXml, saveExcelFile, saveTextFile } from "@/lib/excel";
import { formatDate } from "@/lib/format";
import { importArticles, parseArticleFile } from "@/lib/importExcel";
import type { BackupInfo } from "@/lib/desktop";
import { lastExternalCopyText } from "@/lib/externalCopy";
import { archiveReceipts } from "@/lib/receiptsArchiveStore";
import { archiveRegister } from "@/lib/registerArchiveStore";

/**
 * "Sauvegardes" tab: Excel export and import, JSON backup and restore,
 * external backup folder (desktop app) and full erase.
 */
export function BackupsPanel({ desktop, onMessage }: { desktop: boolean; onMessage: (message: string) => void }) {
  const {
    settings, products, rows, movements, stats, parties, sales, reservations,
    restorationCosts, inventorySessions, inventoryCounts,
  } = useInventory();
  const setMessage = onMessage;
  const jsonRef = useRef<HTMLInputElement>(null);
  const excelRef = useRef<HTMLInputElement>(null);
  const [backupInfo, setBackupInfo] = useState<BackupInfo | null>(null);
  const [externalLastAt, setExternalLastAt] = useState<string | null>(null);
  const [copyingExternal, setCopyingExternal] = useState(false);
  const lanClient = isLanClient();

  useEffect(() => {
    if (!window.stockat?.getBackupInfo) return;
    void window.stockat.getBackupInfo().then(setBackupInfo).catch(() => setMessage("Impossible de lire l’état des sauvegardes."));
    void window.stockat
      .getExternalCopyState?.()
      .then((state) => setExternalLastAt(state.lastAt))
      .catch(() => undefined);
  }, [setMessage]);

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
    const data = isLanClient() ? await lanDownloadBackup() : await exportBackup();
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
    // Sync unsaved photos to disk before exporting a photo-less desktop backup.
    if (window.stockat?.saveBackup) await syncDesktopPhotos();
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
      // Align with electron/main.cjs MAX_BACKUP_BYTES (100 MB) so photo-rich manual exports can be restored.
      if (file.size > 100_000_000) throw new Error("Le fichier dépasse la limite de 100 Mo.");
      const parsed: unknown = JSON.parse(await file.text());
      validateBackup(parsed);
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
      validateBackup(data);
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
    <>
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
              {lanClient ? (
                <span className="muted">Restauration disponible uniquement sur l’ordinateur.</span>
              ) : (
                <>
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
                </>
              )}
            </div>
          </article>
          {desktop ? (
            <article>
              <h3>Copie sur clé USB</h3>
              <p>
                Une fois par semaine, Stockat propose de copier vos données sur une clé USB ou un disque dur externe : il
                suffit de le brancher, la copie se fait toute seule.
              </p>
              <p className="muted">{lastExternalCopyText(externalLastAt)}</p>
              <p className="muted">
                Pour retrouver vos données depuis la clé : bouton « Restaurer » ci-dessus, puis le fichier
                stockat-dernier.json du dossier Stockat-sauvegarde de la clé (gardez la clé branchée pour les photos).
              </p>
              <div className="page-actions">
                <Button variant="secondary" onClick={() => setCopyingExternal(true)}>
                  Copier sur une clé USB maintenant
                </Button>
              </div>
              {copyingExternal ? (
                <ExternalCopyDialog close={() => setCopyingExternal(false)} onDone={(at) => setExternalLastAt(at)} />
              ) : null}
            </article>
          ) : null}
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
      {lanClient ? null : (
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
      )}
    </>
  );
}
