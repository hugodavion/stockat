"use client";

import { REASON_LABEL, TYPE_LABEL } from "@/lib/categories";
import { formatDate, money, qty } from "@/lib/format";
import { daysSince } from "@/lib/stock";
import { formatAge } from "@/lib/format-age";
import type { Movement, ProductRow } from "@/lib/types";

/** Stock counts and the last movements of an existing article. */
export function StockSummary({ row, history }: { row?: ProductRow; history: Movement[] }) {
  return (
    <>
      {row ? (
        <div className="stock-strip">
          <div>
            <span>Initial</span>
            <strong>{qty(row.initialStock)}</strong>
          </div>
          <div>
            <span>Entrées</span>
            <strong>{qty(row.entries)}</strong>
          </div>
          <div>
            <span>Sorties</span>
            <strong>{qty(row.exits)}</strong>
          </div>
          <div className={row.isAlert ? "alert" : ""}>
            <span>Disponible</span>
            <strong>{qty(row.available)}</strong>
          </div>
          {row.inStockSince ? (
            <div>
              <span>En stock depuis</span>
              <strong>{formatAge(daysSince(row.inStockSince))}</strong>
            </div>
          ) : null}
        </div>
      ) : null}

      {history.length > 0 ? (
        <div className="mini-journal">
          <h3>Derniers mouvements</h3>
          <ul>
            {history.map((move) => (
              <li key={move.id}>
                <span>{formatDate(move.date)}</span>
                <span>
                  {TYPE_LABEL[move.type]} · {REASON_LABEL[move.reason]}
                </span>
                <span>
                  {move.type === "entree" ? "+" : "-"}
                  {qty(move.quantity)}
                </span>
                <span>{money(move.unitPrice * move.quantity)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}
