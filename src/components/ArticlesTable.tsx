"use client";

import { Button } from "@/components/ui";
import { MoreActions } from "@/components/MoreActions";
import { money, qty } from "@/lib/format";
import { STATUS_LABEL } from "@/lib/status";
import type { ProductRow } from "@/lib/types";

/**
 * The articles as a dense table, one line each, for reading the stock fast.
 * Same list (filters, order) and same actions as the cards.
 */
export function ArticlesTable({
  items,
  hidePurchase,
  rayonOf,
  webSyncEnabled = false,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  onOpen,
  onSell,
  onBuy,
  onReserve,
  onLabel,
}: {
  items: ProductRow[];
  hidePurchase: boolean;
  /** Rayon of a category; null when the shop has a single rayon (no column). */
  rayonOf: ((category: string) => string) | null;
  webSyncEnabled?: boolean;
  selectedIds?: Set<string>;
  onToggleSelect?: (id: string) => void;
  onToggleSelectAll?: () => void;
  onOpen: (id: string) => void;
  onSell: (id: string) => void;
  onBuy: (id: string) => void;
  onReserve: (id: string) => void;
  onLabel: (id: string) => void;
}) {
  const showSelect = Boolean(webSyncEnabled && selectedIds && onToggleSelect && onToggleSelectAll);
  const allSelected = showSelect && items.length > 0 && items.every((item) => selectedIds!.has(item.id));
  return (
    <div className="table-wrap articles-table">
      <table>
        <thead>
          <tr>
            {showSelect ? (
              <th>
                <input
                  type="checkbox"
                  aria-label="Tout sélectionner"
                  checked={allSelected}
                  onChange={() => onToggleSelectAll?.()}
                />
              </th>
            ) : null}
            <th>Référence</th>
            <th>Nom</th>
            {rayonOf ? <th>Rayon</th> : null}
            <th>Catégorie</th>
            <th>État</th>
            <th className="num">Disponible</th>
            {hidePurchase ? null : <th className="num">Prix d&apos;achat</th>}
            <th className="num">Prix de vente</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const sellable = item.sellable ?? item.available;
            return (
              <tr key={item.id} className={item.isOut ? "is-out" : item.isAlert ? "is-alert" : undefined}>
                {showSelect ? (
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Sélectionner ${item.name}`}
                      checked={selectedIds!.has(item.id)}
                      onChange={() => onToggleSelect?.(item.id)}
                    />
                  </td>
                ) : null}
                <td>{item.reference}</td>
                <td>
                  <button type="button" className="text-btn" onClick={() => onOpen(item.id)}>
                    {item.name}
                  </button>
                  {item.consignment ? <span className="pill"> Dépôt</span> : null}
                  {webSyncEnabled && item.webPublished ? (
                    <span className="pill" title="Publié sur le site web"> En ligne</span>
                  ) : null}
                </td>
                {rayonOf ? <td>{rayonOf(item.category)}</td> : null}
                <td>{item.category}</td>
                <td>
                  <span className={`pill status-${item.status}`}>{STATUS_LABEL[item.status]}</span>
                </td>
                <td className={`num${item.isAlert || item.isOut ? " alert-text" : ""}`}>{qty(sellable)}</td>
                {hidePurchase ? null : <td className="num">{money(item.purchasePrice)}</td>}
                <td className="num">{money(item.salePrice)}</td>
                <td className="row-actions">
                  <Button type="button" variant="exit" disabled={sellable <= 0} onClick={() => onSell(item.id)}>
                    Vendre
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => onOpen(item.id)}>
                    Fiche
                  </Button>
                  <MoreActions
                    actions={[
                      { label: "Imprimer l'étiquette", onClick: () => onLabel(item.id) },
                      { label: "Réserver pour un client", onClick: () => onReserve(item.id), disabled: sellable <= 0 },
                      { label: "Noter un achat (entrée en stock)", onClick: () => onBuy(item.id) },
                    ]}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
