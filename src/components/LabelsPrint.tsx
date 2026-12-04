"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Button } from "@/components/ui";
import { useInventoryContext } from "@/components/InventoryProvider";
import { canEncode, code128Path } from "@/lib/barcode";
import {
  detailsOf,
  dimensionsOf,
  expandLabels,
  loadLabelOptions,
  pageGeometry,
  paginateLabels,
  SHEET_PRESETS,
  sanitizeLabelOptions,
  sheetPreset,
  storeLabelOptions,
  tagPrice,
  type LabelOptions,
  type SheetPresetId,
} from "@/lib/labels";
import { productPriceSettings, splitMoney } from "@/lib/vat";
import type { ProductRow } from "@/lib/types";

const MAX_LABELS = 2_000;

/**
 * Etiquettes prix a poser sur les meubles. Ouverte pour un article (depuis sa
 * carte ou sa fiche) ou pour plusieurs (bouton Etiquettes de la page Articles).
 */
export function LabelsPrint() {
  const { labelProductIds, closeLabel, rows, settings } = useInventoryContext();
  if (!labelProductIds?.length) return null;
  const picked = labelProductIds
    .map((id) => rows.find((row) => row.id === id))
    .filter((row): row is ProductRow => Boolean(row));
  if (!picked.length) return null;
  return <LabelsPrintInner key={labelProductIds.join(",")} rows={picked} shop={settings?.businessName?.trim() || ""} settings={settings} onClose={closeLabel} />;
}

function LabelsPrintInner({
  rows,
  shop,
  settings,
  onClose,
}: {
  rows: ProductRow[];
  shop: string;
  settings: ReturnType<typeof useInventoryContext>["settings"];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const [options, setOptions] = useState<LabelOptions>(loadLabelOptions);
  const [selected, setSelected] = useState<Set<string>>(() => {
    // Un seul article : on l'imprime meme s'il n'est plus en stock.
    if (rows.length === 1) return new Set([rows[0].id]);
    const inStock = rows.filter((row) => row.available > 0);
    return new Set((inStock.length ? inStock : rows).map((row) => row.id));
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canPreview = typeof window !== "undefined" && Boolean(window.stockat?.previewPrint);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    storeLabelOptions(options);
  }, [options]);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.classList.add("printing-doc");
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };
    document.addEventListener("keydown", onKeyDown);
    dialog.current?.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.classList.remove("printing-doc");
      previous?.focus();
    };
  }, []);

  const chosen = useMemo(() => rows.filter((row) => selected.has(row.id)), [rows, selected]);
  const labels = useMemo(() => expandLabels(chosen, options.copies).slice(0, MAX_LABELS), [chosen, options.copies]);
  const pages = useMemo(() => paginateLabels(labels, options), [labels, options]);
  const geometry = pageGeometry(options);
  const sheet = sheetPreset(options.preset);
  const pageRule =
    options.mode === "rouleau"
      ? `@media print { @page { size: ${geometry.pageWidth}mm ${geometry.pageHeight}mm; margin: 0; } }`
      : "@media print { @page { size: A4; margin: 0; } }";
  const sheetVars = {
    "--page-w": `${geometry.pageWidth}mm`,
    "--page-h": `${geometry.pageHeight}mm`,
    "--label-w": `${geometry.labelWidth}mm`,
    "--label-h": `${geometry.labelHeight}mm`,
    "--cols": geometry.cols,
    "--rows": geometry.rows,
    "--margin-top": `${geometry.marginTop}mm`,
    "--margin-left": `${geometry.marginLeft}mm`,
  } as CSSProperties;

  const patch = (next: Partial<LabelOptions>) => setOptions((current) => sanitizeLabelOptions({ ...current, ...next }));
  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const run = async (action: "preview" | "print") => {
    if (busy || labels.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const desktop = window.stockat;
      if (action === "preview" && desktop?.previewPrint) await desktop.previewPrint();
      else if (action === "print" && desktop?.printDocument) await desktop.printDocument();
      else window.print();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  // Prix affiche au client : toujours TTC, meme si les prix sont saisis HT, au taux de l'article.
  const priceOf = (row: ProductRow) => splitMoney(row.salePrice, productPriceSettings(row, settings)).ttc;
  const single = rows.length === 1;

  return (
    <div className="labels-root print-root">
      <style>{pageRule}</style>
      <button className="modal-backdrop no-print" aria-label="Fermer" onClick={onClose} type="button" />
      <div ref={dialog} className="labels-panel print-panel" role="dialog" aria-modal="true" aria-labelledby="labels-title">
        <header className="modal-head no-print">
          <div>
            <h2 id="labels-title">{single ? "Étiquette article" : "Étiquettes"}</h2>
            <p>
              {labels.length} étiquette{labels.length > 1 ? "s" : ""} · {pages.length} page
              {pages.length > 1 ? "s" : ""}
              {options.mode === "rouleau" ? " (une par étiquette du rouleau)" : " A4"}
            </p>
          </div>
          <div className="page-actions">
            <Button type="button" variant="secondary" data-initial-focus onClick={onClose}>
              Fermer
            </Button>
            {canPreview ? (
              <Button type="button" variant="secondary" disabled={busy || labels.length === 0} onClick={() => void run("preview")}>
                Aperçu PDF
              </Button>
            ) : null}
            <Button type="button" disabled={busy || labels.length === 0} onClick={() => void run("print")}>
              Imprimer
            </Button>
          </div>
        </header>
        {error ? (
          <p className="form-error no-print labels-error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="labels-body">
          <aside className="labels-options no-print">
            <fieldset>
              <legend>Papier</legend>
              <label className="check">
                <input type="radio" name="labels-mode" checked={options.mode === "planche"} onChange={() => patch({ mode: "planche" })} />
                Feuille A4 d&apos;étiquettes (imprimante de bureau)
              </label>
              <label className="check">
                <input type="radio" name="labels-mode" checked={options.mode === "rouleau"} onChange={() => patch({ mode: "rouleau" })} />
                Rouleau (imprimante d&apos;étiquettes)
              </label>
              {options.mode === "planche" ? (
                <>
                  <label className="stack">
                    Taille des étiquettes
                    <select value={options.preset} onChange={(event) => patch({ preset: event.target.value as SheetPresetId })}>
                      {SHEET_PRESETS.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="stack">
                    Étiquettes déjà décollées sur la feuille
                    <input
                      type="number"
                      min={0}
                      max={sheet.cols * sheet.rows - 1}
                      value={options.skip}
                      onChange={(event) => patch({ skip: Number(event.target.value) })}
                    />
                  </label>
                </>
              ) : (
                <div className="two-col">
                  <label className="stack">
                    Largeur (mm)
                    <input type="number" min={15} max={200} value={options.rollWidth} onChange={(event) => patch({ rollWidth: Number(event.target.value) })} />
                  </label>
                  <label className="stack">
                    Hauteur (mm)
                    <input type="number" min={10} max={200} value={options.rollHeight} onChange={(event) => patch({ rollHeight: Number(event.target.value) })} />
                  </label>
                </div>
              )}
            </fieldset>

            <fieldset>
              <legend>Sur l&apos;étiquette</legend>
              {(
                [
                  ["showShop", "Nom de la boutique"],
                  ["showDetails", "Matière, époque, style"],
                  ["showDimensions", "Dimensions"],
                  ["showDescription", "Description"],
                  ["showPrice", "Prix (TTC)"],
                  ["showReference", "Référence"],
                  ["showFrame", "Cadre décoratif"],
                  ["showBarcode", "Code-barres (seulement si vous avez une douchette)"],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="check">
                  <input type="checkbox" checked={options[key]} onChange={(event) => patch({ [key]: event.target.checked })} />
                  {label}
                </label>
              ))}
            </fieldset>

            {!single ? (
              <>
                <fieldset>
                  <legend>Combien</legend>
                  <label className="check">
                    <input type="radio" name="labels-copies" checked={options.copies === "une"} onChange={() => patch({ copies: "une" })} />
                    Une étiquette par article
                  </label>
                  <label className="check">
                    <input type="radio" name="labels-copies" checked={options.copies === "stock"} onChange={() => patch({ copies: "stock" })} />
                    Une par pièce en stock
                  </label>
                </fieldset>
                <fieldset>
                  <legend>
                    Articles ({chosen.length}/{rows.length})
                  </legend>
                  <div className="labels-select-all">
                    <button type="button" className="text-btn" onClick={() => setSelected(new Set(rows.map((row) => row.id)))}>
                      Tout cocher
                    </button>
                    <button type="button" className="text-btn" onClick={() => setSelected(new Set())}>
                      Tout décocher
                    </button>
                  </div>
                  <ul className="labels-pick">
                    {rows.map((row) => (
                      <li key={row.id}>
                        <label className="check">
                          <input type="checkbox" checked={selected.has(row.id)} onChange={() => toggle(row.id)} />
                          <span>
                            <strong>{row.reference}</strong> {row.name}
                            <small> · {row.available} en stock</small>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>
              </>
            ) : null}
          </aside>

          <div className="labels-preview">
            {labels.length === 0 ? (
              <p className="muted padded no-print">Cochez au moins un article.</p>
            ) : (
              <div className={`labels-sheet print-sheet mode-${options.mode}`} style={sheetVars}>
                {pages.map((page, pageIndex) => (
                  <section key={pageIndex} className="label-page" aria-label={`Page ${pageIndex + 1}`}>
                    {page.slots.map((row, slotIndex) =>
                      row ? (
                        <PriceTag
                          key={slotIndex}
                          row={row}
                          shop={shop}
                          logo={settings?.logoOnLabels && settings.shopLogo ? settings.shopLogo : ""}
                          options={options}
                          price={priceOf(row)}
                        />
                      ) : (
                        <span key={slotIndex} className="product-label label-empty" aria-hidden="true" />
                      ),
                    )}
                  </section>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function PriceTag({
  row,
  shop,
  logo,
  options,
  price,
}: {
  row: ProductRow;
  shop: string;
  /** Shop logo shown instead of the shop name, when the shop asked for it. */
  logo: string;
  options: LabelOptions;
  price: number;
}) {
  const details = options.showDetails ? detailsOf(row) : "";
  const dimensions = options.showDimensions ? dimensionsOf(row) : "";
  return (
    <article className={`product-label${options.showFrame ? " framed" : ""}`}>
      <div className="label-inner">
        {options.showShop && logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logo} alt="" className="label-logo" />
        ) : options.showShop && shop ? (
          <small className="label-shop">{shop}</small>
        ) : null}
        <h1 className="label-name">{row.name}</h1>
        {details ? <p className="label-details">{details}</p> : null}
        {dimensions ? <p className="label-dimensions">{dimensions}</p> : null}
        {options.showDescription && row.description ? <p className="label-desc">{row.description}</p> : null}
        {options.showPrice ? <strong className="label-price">{tagPrice(price)}</strong> : null}
        {options.showBarcode && canEncode(row.reference) ? <Barcode text={row.reference} /> : null}
        {options.showReference && row.reference ? <p className="label-reference">Réf. {row.reference}</p> : null}
      </div>
    </article>
  );
}

function Barcode({ text }: { text: string }) {
  const { width, d } = useMemo(() => code128Path(text, 10), [text]);
  return (
    <svg className="label-barcode" viewBox={`0 0 ${width} 10`} preserveAspectRatio="none" role="img" aria-label={`Code-barres ${text}`}>
      <path d={d} fill="#000" />
    </svg>
  );
}
