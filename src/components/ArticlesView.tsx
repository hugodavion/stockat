"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { ArticlesTable } from "@/components/ArticlesTable";
import { MoreActions } from "@/components/MoreActions";
import { openPhotoPhone } from "@/components/PhotoPhone";
import { Button, Empty } from "@/components/ui";
import { useInventoryContext } from "@/components/InventoryProvider";
import { useWebSync } from "@/components/WebSyncProvider";
import { useInventory } from "@/hooks/useInventory";
import { setProductsWebPublished } from "@/lib/webSync";
import { categoriesOf, filterByRayon, rayonList, rayonOf, shownRayon } from "@/lib/rayons";
import { categoryList } from "@/lib/categories";
import { saveSettings } from "@/lib/db";
import { isDesktop } from "@/lib/desktop";
import { money, qty } from "@/lib/format";
import { buildRows, daysSince, DEFAULT_DORMANT_DAYS } from "@/lib/stock";
import { formatAge } from "@/lib/format-age";
import { useMainPhoto } from "@/lib/photos";
import { STATUS_LABEL, STATUSES } from "@/lib/status";
import type { ProductRow, ProductStatus } from "@/lib/types";

/** Filters shown as buttons: the views used every day. The others are in a list. */
const MAIN_VIEWS = ["tous", "en_stock", "reserve", "vendu"] as const;
type OtherFilter = "" | "en-ligne" | "restauration" | "stock-bas" | "dormants" | "archives";

function subscribeDesktop() {
  return () => {};
}

export function ArticlesView() {
  const params = useSearchParams();
  const { products, movements, rows, stats, settings, ready } = useInventory();
  const { openProduct, openMovement, openReservation, openInventory, openLabel, openLabels } = useInventoryContext();
  const { config: webSyncConfig } = useWebSync();
  const webSyncEnabled = Boolean(webSyncConfig?.enabled);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkMessage, setBulkMessage] = useState("");
  const desktop = useSyncExternalStore(subscribeDesktop, isDesktop, () => false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("tous");
  // Rayon filter (Meubles, Vêtements…), shown only when the shop has several rayons.
  const [chosenRayon, setRayon] = useState("tous");
  // Back to all rayons if the chosen one was renamed or removed meanwhile.
  const rayon = shownRayon(chosenRayon, settings);
  const rayons = rayonList(settings);
  const [status, setStatus] = useState<"tous" | ProductStatus>(() => {
    const raw = params.get("statut");
    return STATUSES.includes(raw as ProductStatus) ? (raw as ProductStatus) : "tous";
  });
  const [onlyAlert, setOnlyAlert] = useState(params.get("alerte") === "1");
  const [archivedOnly, setArchivedOnly] = useState(false);
  const [onlyDormant, setOnlyDormant] = useState(params.get("dormants") === "1");
  const [onlyWebPublished, setOnlyWebPublished] = useState(false);
  const dormantDays = settings?.dormantDays ?? DEFAULT_DORMANT_DAYS;
  // Shop mode: customers may see this screen, so purchase prices and margins can be hidden.
  const hidePurchase = Boolean(settings?.hidePurchasePrices);
  // Cards or table: remembered on this computer (not in backups), cards by default.
  const asTable = settings?.articlesView === "tableau";
  const dormantCount = rows.filter((item) => (daysSince(item.inStockSince) ?? 0) >= dormantDays).length;
  const archivedRows = useMemo(
    () => buildRows(products, movements, true).filter((item) => item.archived === 1),
    [products, movements],
  );
  const sourceRows = archivedOnly ? archivedRows : rows;
  // The list shows the one "other" filter in use, derived from the filter states.
  const otherFilter: OtherFilter = archivedOnly
    ? "archives"
    : onlyWebPublished
      ? "en-ligne"
      : onlyAlert
        ? "stock-bas"
        : onlyDormant
          ? "dormants"
          : status === "restauration"
            ? "restauration"
            : "";
  function clearFilters() {
    setStatus("tous");
    setOnlyAlert(false);
    setOnlyDormant(false);
    setOnlyWebPublished(false);
    setArchivedOnly(false);
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sourceRows.filter((item) => {
      if (onlyWebPublished && !item.webPublished) return false;
      if (onlyAlert && !item.isAlert) return false;
      if (onlyDormant && (daysSince(item.inStockSince) ?? 0) < dormantDays) return false;
      if (category !== "tous" && item.category !== category) return false;
      if (rayon !== "tous" && rayonOf(item.category, settings) !== rayon) return false;
      if (status !== "tous" && item.status !== status) return false;
      if (!q) return true;
      return (
        item.reference.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [sourceRows, search, category, rayon, settings, onlyWebPublished, onlyAlert, onlyDormant, dormantDays, status]);

  const totals = useMemo(
    () =>
      filtered.reduce(
        (sum, item) => {
          const pieces = Math.max(item.available, 0);
          return {
            pieces: sum.pieces + pieces,
            sale: sum.sale + pieces * item.salePrice,
            purchase: sum.purchase + pieces * item.purchasePrice,
          };
        },
        { pieces: 0, sale: 0, purchase: 0 },
      ),
    [filtered],
  );
  // The category filter lists the shown rayon's categories only, so the two filters never contradict.
  const categories = useMemo(
    () => (rayon === "tous" ? categoryList(settings, products) : categoriesOf(rayon, settings, products)),
    [rayon, settings, products],
  );

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    const visibleIds = filtered.map((item) => item.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) visibleIds.forEach((id) => next.delete(id));
      else visibleIds.forEach((id) => next.add(id));
      return next;
    });
  }

  async function bulkPublish(published: boolean) {
    const ids = [...selectedIds];
    if (!ids.length) return;
    const result = await setProductsWebPublished(ids, published);
    const skipped = result.skippedZeroPrice + result.skippedArchived;
    setBulkMessage(
      published
        ? `${result.updated} article${result.updated > 1 ? "s" : ""} publié${result.updated > 1 ? "s" : ""} sur le site${skipped ? ` (${skipped} ignoré${skipped > 1 ? "s" : ""} : prix 0 € ou archivé)` : ""}.`
        : `${result.updated} article${result.updated > 1 ? "s" : ""} retiré${result.updated > 1 ? "s" : ""} du site.`,
    );
    setSelectedIds(new Set());
  }

  if (!ready) {
    return (
      <div className="page-loading" role="status" aria-live="polite" aria-busy="true">
        Chargement des articles...
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Le catalogue</p>
          <h1>Articles</h1>
          <p className="page-hint">
            Nouvel article : créer la fiche d'un article. Achat : noter l'arrivée d'un article déjà dans le catalogue.
          </p>
        </div>
        <div className="page-actions">
          {desktop ? <Button variant="secondary" onClick={openPhotoPhone}>Photo du téléphone</Button> : null}
          <Button variant="secondary" onClick={openInventory}>Inventaire guidé</Button>
          <Button variant="entry" onClick={() => openMovement({ type: "entree", reason: "achat" })}>
            Achat
          </Button>
          <Button variant="exit" onClick={() => openMovement({ type: "sortie", reason: "vente" })}>
            Vendre
          </Button>
          <Button onClick={() => openProduct()}>Nouvel article</Button>
        </div>
      </header>

      <div className="segmented view-switch" role="group" aria-label="Affichage">
        {(["cartes", "tableau"] as const).map((view) => (
          <button
            key={view}
            type="button"
            className={(view === "tableau") === asTable ? "on" : ""}
            aria-pressed={(view === "tableau") === asTable}
            onClick={() => void saveSettings({ articlesView: view })}
          >
            {view === "cartes" ? "Cartes" : "Tableau"}
          </button>
        ))}
      </div>
      {rayons.length > 1 ? (
        <div className="segmented rayon-tabs" role="group" aria-label="Rayon">
          {["tous", ...rayons].map((item) => (
            <button
              key={item}
              type="button"
              className={rayon === item ? "on" : ""}
              aria-pressed={rayon === item}
              onClick={() => {
                setRayon(item);
                setCategory("tous");
              }}
            >
              {item === "tous" ? "Tous les rayons" : item} · {qty(filterByRayon(rows, item, settings).length)}
            </button>
          ))}
        </div>
      ) : null}
      <div className="filter-bar">
        <fieldset className="status-chips">
          <legend className="sr-only">Filtrer les articles</legend>
          {MAIN_VIEWS.map((view) => {
            const count = view === "tous" ? rows.length : rows.filter((row) => row.status === view).length;
            const on = !otherFilter && status === view;
            return (
              <button
                key={view}
                type="button"
                className={on ? `on status-${view}` : `status-${view}`}
                aria-pressed={on}
                onClick={() => {
                  clearFilters();
                  setStatus(view);
                }}
              >
                {view === "tous" ? "Tous" : STATUS_LABEL[view]} · {qty(count)}
              </button>
            );
          })}
        </fieldset>
        <label className="other-filter">
          <span>Autres filtres</span>
          <select
            value={otherFilter}
            onChange={(e) => {
              const next = e.target.value as OtherFilter;
              clearFilters();
              if (next === "en-ligne") setOnlyWebPublished(true);
              if (next === "restauration") setStatus("restauration");
              if (next === "stock-bas") setOnlyAlert(true);
              if (next === "dormants") setOnlyDormant(true);
              if (next === "archives") setArchivedOnly(true);
            }}
          >
            <option value="">Aucun</option>
            {webSyncEnabled ? (
              <option value="en-ligne">Publiés en ligne · {qty(rows.filter((row) => row.webPublished === true).length)}</option>
            ) : null}
            <option value="restauration">En restauration · {qty(rows.filter((row) => row.status === "restauration").length)}</option>
            <option value="stock-bas">Stock bas · {qty(stats.alertCount)}</option>
            <option value="dormants">En stock depuis longtemps · {qty(dormantCount)}</option>
            <option value="archives">Archivés · {qty(archivedRows.length)}</option>
          </select>
        </label>
      </div>

      <div className="toolbar">
        <label className="sr-only" htmlFor="articles-recherche">
          Rechercher dans les articles
        </label>
        <input
          id="articles-recherche"
          className="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Rechercher un article, une référence..."
        />
        <label className="sr-only" htmlFor="articles-categorie">
          Filtrer par catégorie
        </label>
        <select
          id="articles-categorie"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="tous">Toutes les catégories</option>
          {categories.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <span className="toolbar-count" role="status" aria-live="polite">
          {filtered.length} article{filtered.length > 1 ? "s" : ""}
        </span>
        {filtered.length > 0 ? (
          <Button type="button" variant="secondary" onClick={() => openLabels(filtered.map((item) => item.id))}>
            Imprimer des étiquettes
          </Button>
        ) : null}
      </div>
      {filtered.length > 0 ? (
        <p className="toolbar-totals" aria-label="Valeur des articles affichés">
          <span>
            Valeur de vente <strong>{money(totals.sale)}</strong>
          </span>
          {hidePurchase ? null : (
            <>
              <span>
                Valeur d&apos;achat <strong>{money(totals.purchase)}</strong>
              </span>
              <span>
                Marge potentielle <strong>{money(totals.sale - totals.purchase)}</strong>
              </span>
            </>
          )}
          <span>
            {qty(totals.pieces)} pièce{totals.pieces > 1 ? "s" : ""} en stock
          </span>
        </p>
      ) : null}

      {webSyncEnabled && selectedIds.size > 0 ? (
        <div className="toast" role="region" aria-label="Actions groupées boutique en ligne">
          <span>
            {selectedIds.size} article{selectedIds.size > 1 ? "s" : ""} sélectionné{selectedIds.size > 1 ? "s" : ""}
          </span>{" "}
          <Button type="button" onClick={() => void bulkPublish(true)}>
            Publier sur le site
          </Button>{" "}
          <Button type="button" variant="secondary" onClick={() => void bulkPublish(false)}>
            Retirer du site
          </Button>{" "}
          <Button type="button" variant="ghost" onClick={() => setSelectedIds(new Set())}>
            Désélectionner
          </Button>
        </div>
      ) : null}

      {bulkMessage ? (
        <p className="toast" role="status" aria-live="polite" onClick={() => setBulkMessage("")}>
          {bulkMessage}
        </p>
      ) : null}

      {filtered.length === 0 ? (
        <Empty
          title={rows.length === 0 ? "Aucun article pour l'instant" : "Aucun résultat"}
          text={
            rows.length === 0
              ? "Nouvel article : créer la fiche d'un article (nom, prix, photo). Achat : noter l'arrivée d'un article déjà dans le catalogue."
              : "Essayez un autre mot ou un autre filtre."
          }
          action={
            rows.length === 0 ? (
              <Button onClick={() => openProduct()}>Ajouter le premier article</Button>
            ) : undefined
          }
        />
      ) : asTable ? (
        <ArticlesTable
          items={filtered}
          hidePurchase={hidePurchase}
          rayonOf={rayons.length > 1 ? (category) => rayonOf(category, settings) : null}
          webSyncEnabled={webSyncEnabled}
          selectedIds={selectedIds}
          onToggleSelect={toggleSelect}
          onToggleSelectAll={toggleSelectAll}
          onOpen={(id) => openProduct(id)}
          onSell={(id) => openMovement({ type: "sortie", productId: id, reason: "vente" })}
          onBuy={(id) => openMovement({ type: "entree", productId: id, reason: "achat" })}
          onReserve={(id) => openReservation(id)}
          onLabel={(id) => openLabel(id)}
        />
      ) : (
        <div className="catalog">
          {filtered.map((item) => (
            <ArticleCard
              key={item.id}
              item={item}
              dormantDays={dormantDays}
              hidePurchase={hidePurchase}
              webSyncEnabled={webSyncEnabled}
              selected={selectedIds.has(item.id)}
              onToggleSelect={() => toggleSelect(item.id)}
              onOpen={() => openProduct(item.id)}
              onSell={() => openMovement({ type: "sortie", productId: item.id, reason: "vente" })}
              onBuy={() => openMovement({ type: "entree", productId: item.id, reason: "achat" })}
              onReserve={() => openReservation(item.id)}
              onLabel={() => openLabel(item.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ArticleCard({
  dormantDays,
  hidePurchase,
  webSyncEnabled,
  selected,
  onToggleSelect,
  item,
  onOpen,
  onSell,
  onBuy,
  onReserve,
  onLabel,
}: {
  item: ProductRow;
  dormantDays: number;
  hidePurchase: boolean;
  webSyncEnabled: boolean;
  selected: boolean;
  onToggleSelect: () => void;
  onOpen: () => void;
  onSell: () => void;
  onBuy: () => void;
  onReserve: () => void;
  onLabel: () => void;
}) {
  const photo = useMainPhoto(item);
  return (
    <article className={`article-card ${item.isOut ? "is-out" : item.isAlert ? "is-alert" : ""}`}>
      <button
        type="button"
        className={`article-visual${photo ? "" : " no-photo"}`}
        onClick={onOpen}
        aria-label={`Ouvrir la fiche de ${item.name}`}
      >
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" loading="lazy" />
        ) : (
          <span className="article-fallback">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M4 10V7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3M3 10h18v6H3zM5 16v3M19 16v3" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
            </svg>
            {item.category}
          </span>
        )}
      </button>
      <div className="article-body">
        <div className="article-top">
          {webSyncEnabled ? (
            <input
              type="checkbox"
              aria-label={`Sélectionner ${item.name}`}
              checked={selected}
              onChange={onToggleSelect}
            />
          ) : null}
          <span className={`pill status-${item.status}`}>{STATUS_LABEL[item.status]}</span>
          {item.consignment ? <span className="pill" title="Article en dépôt-vente">Dépôt</span> : null}
          {webSyncEnabled && item.webPublished ? (
            <span className="pill" title="Publié sur le site web">En ligne</span>
          ) : null}
          <small>{item.reference}</small>
        </div>
        <button type="button" className="article-title" onClick={onOpen}>
          {item.name}
        </button>
        {item.description ? <p className="article-desc">{item.description}</p> : null}
        {item.inStockSince && (daysSince(item.inStockSince) ?? 0) >= 30 ? (
          <p className={`age-badge ${(daysSince(item.inStockSince) ?? 0) >= dormantDays ? "dormant" : ""}`}>
            En stock depuis {formatAge(daysSince(item.inStockSince))}
          </p>
        ) : null}
        <div className="article-facts">
          <div>
            <span>Disponible</span>
            <strong className={item.isAlert || item.isOut ? "alert-text" : ""}>{qty(item.sellable ?? item.available)}</strong>
          </div>
          {hidePurchase ? null : (
            <div>
              <span>Achat</span>
              <strong>{money(item.purchasePrice)}</strong>
            </div>
          )}
          <div>
            <span>Vente</span>
            <strong>{money(item.salePrice)}</strong>
          </div>
        </div>
        <div className="article-actions">
          <Button type="button" variant="exit" disabled={(item.sellable ?? item.available) <= 0} onClick={onSell}>
            Vendre
          </Button>
          <Button type="button" variant="secondary" onClick={onOpen}>
            Fiche
          </Button>
          <MoreActions
            actions={[
              { label: "Imprimer l'étiquette", onClick: onLabel },
              { label: "Réserver pour un client", onClick: onReserve, disabled: (item.sellable ?? item.available) <= 0 },
              { label: "Noter un achat (entrée en stock)", onClick: onBuy },
            ]}
          />
        </div>
      </div>
    </article>
  );
}
