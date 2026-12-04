"use client";

import { legalIdLine } from "@/lib/legalId";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Button, Empty } from "@/components/ui";
import { useInventoryContext } from "@/components/InventoryProvider";
import { useInventory } from "@/hooks/useInventory";
import { buildSimpleWorkbook, saveExcelFile } from "@/lib/excel";
import { formatDate, money } from "@/lib/format";
import { buildRegister } from "@/lib/purchaseRegister";
import { isDesktop } from "@/lib/desktop";

/** The desktop bridge never appears or disappears while the page is open. */
function subscribeNothing() {
  return () => undefined;
}

export function RegistreView() {
  const { movements, products, parties, settings, ready } = useInventory();
  const { openMovement, openLotPurchase } = useInventoryContext();
  const [year, setYear] = useState<string>("tout");
  const [printing, setPrinting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  // False while pre-rendering (no desktop bridge there), then the real value.
  const desktop = useSyncExternalStore(subscribeNothing, isDesktop, () => false);

  const all = useMemo(
    () => buildRegister(movements, products, parties, settings?.customFields ?? []),
    [movements, products, parties, settings?.customFields],
  );
  const years = useMemo(
    () => [...new Set(all.map((entry) => String(new Date(entry.date).getFullYear())))].sort().reverse(),
    [all],
  );
  const entries = year === "tout" ? all : all.filter((entry) => String(new Date(entry.date).getFullYear()) === year);
  const missing = entries.filter((entry) => entry.missingIdentity).length;

  // Mode impression : seule la feuille du registre part a l'imprimante.
  useEffect(() => {
    if (!printing) return;
    document.body.classList.add("printing-doc");
    return () => document.body.classList.remove("printing-doc");
  }, [printing]);

  async function print(preview: boolean) {
    setPrinting(true);
    setBusy(true);
    setMessage("");
    try {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const desktop = window.stockat;
      if (preview && desktop?.previewPrint) await desktop.previewPrint();
      else if (!preview && desktop?.printDocument) await desktop.printDocument();
      else window.print();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Impression impossible.");
    } finally {
      setPrinting(false);
      setBusy(false);
    }
  }

  async function exportExcel() {
    const xml = buildSimpleWorkbook(
      "Registre des achats",
      [
        "N° d'ordre",
        "Date",
        "Référence",
        "Description de l'objet",
        "Quantité",
        "Prix unitaire",
        "Prix total",
        "Mode de règlement",
        "Vendeur",
        "Domicile du vendeur",
        "Pièce d'identité",
        "Naissance",
        "État",
      ],
      entries.map((entry) => [
        entry.order,
        formatDate(entry.date),
        entry.reference,
        entry.description,
        entry.quantity,
        entry.unitPrice,
        entry.total,
        entry.payment,
        entry.sellerName,
        entry.sellerAddress,
        entry.sellerIdentity,
        entry.sellerBirth,
        entry.voided ? "Annulé" : "",
      ]),
    );
    await saveExcelFile(xml, `registre-des-achats-${year === "tout" ? "complet" : year}.xls`);
    setMessage("Registre exporté.");
  }

  if (!ready) return <div className="page-loading">Chargement…</div>;

  return (
    <div className="page">
      <header className="page-head no-print">
        <div>
          <p className="eyebrow">Achats d&apos;occasion</p>
          <h1>Registre des achats</h1>
          <p className="page-hint">
            La liste de tous vos achats, dans l&apos;ordre, avec l&apos;identité du vendeur. La loi l&apos;exige de
            tout commerçant qui rachète des objets d&apos;occasion à des particuliers (on l&apos;appelle aussi « livre
            de police »). Stockat le remplit tout seul à chaque achat ; pour un particulier, notez sa pièce
            d&apos;identité dans la fenêtre Achat.
          </p>
        </div>
        <div className="page-actions">
          <Button variant="secondary" onClick={openLotPurchase}>
            Achat en lot
          </Button>
          <Button variant="entry" onClick={() => openMovement({ type: "entree", reason: "achat" })}>
            Achat
          </Button>
        </div>
      </header>

      <div className="toolbar no-print">
        <select aria-label="Année" value={year} onChange={(e) => setYear(e.target.value)}>
          <option value="tout">Toutes les années</option>
          {years.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
        <span className="toolbar-count">
          {entries.length} acquisition{entries.length > 1 ? "s" : ""}
        </span>
        {entries.length ? (
          <>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void exportExcel()}>
              Exporter Excel
            </Button>
            {typeof window !== "undefined" && window.stockat?.previewPrint ? (
              <Button type="button" variant="secondary" disabled={busy} onClick={() => void print(true)}>
                Aperçu PDF
              </Button>
            ) : null}
            <Button type="button" disabled={busy} onClick={() => void print(false)}>
              Imprimer
            </Button>
          </>
        ) : null}
      </div>
      {missing ? (
        <p className="form-error no-print" role="status">
          {missing} achat{missing > 1 ? "s" : ""} sans vendeur ou sans pièce d&apos;identité. Ouvrez le journal et
          corrigez-les (bouton Corriger) pour compléter le registre.
        </p>
      ) : null}
      {message ? <p className="toast no-print">{message}</p> : null}

      {entries.length === 0 ? (
        <Empty title="Aucun achat enregistré" text="Chaque achat enregistré avec le bouton Achat apparaîtra ici." />
      ) : (
        <div className={`table-wrap register ${printing ? "print-root" : ""}`}>
          {printing ? <style>{"@media print { @page { size: A4 landscape; margin: 10mm; } }"}</style> : null}
          <div className="print-panel">
            <div className="print-sheet">
              <h2 className="register-title">
                Registre des achats · {settings?.businessName || "Stockat"}
                {settings?.siret ? ` · ${legalIdLine(settings.siret)}` : ""}
                {year !== "tout" ? ` · ${year}` : ""}
              </h2>
              <table className="ledger register-table">
                <thead>
                  <tr>
                    <th>N°</th>
                    <th>Date</th>
                    <th>Objet</th>
                    <th className="num">Qté</th>
                    <th className="num">Prix</th>
                    <th>Règlement</th>
                    <th>Vendeur et domicile</th>
                    <th>Pièce d&apos;identité / naissance</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr key={entry.movementId} className={entry.voided ? "is-voided" : entry.missingIdentity ? "is-missing" : undefined}>
                      <td>{entry.order}</td>
                      <td>{formatDate(entry.date)}</td>
                      <td>
                        <strong>{entry.reference}</strong> {entry.description}
                      </td>
                      <td className="num">{entry.quantity}</td>
                      <td className="num">{money(entry.total)}</td>
                      <td>{entry.payment || "-"}</td>
                      <td>
                        {entry.sellerName || "-"}
                        {entry.sellerAddress ? <small className="block-note">{entry.sellerAddress}</small> : null}
                      </td>
                      <td>
                        {entry.sellerIdentity || "-"}
                        {entry.sellerBirth ? <small className="block-note">Né(e) {entry.sellerBirth}</small> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      <p className="footnote no-print">
        Chaque achat garde son numéro pour toujours. Les achats annulés restent visibles (barrés) : un registre
        ne s&apos;efface pas.
        {desktop ? (
          <>
            {" "}
            Une copie du registre est enregistrée automatiquement, chaque mois, dans Documents › Stockat › sauvegardes
            › registre (fichier Excel). Chaque ligne y porte une empreinte qui révèle toute modification après coup.
          </>
        ) : null}{" "}
        Vérifiez auprès de votre préfecture la forme demandée (cahier papier numéroté et signé, ou tenue sur
        ordinateur).
      </p>
    </div>
  );
}
