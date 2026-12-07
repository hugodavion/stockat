"use client";

import { Field } from "@/components/ui";
import { money, parseAmount } from "@/lib/format";
import type { PaymentMethod } from "@/lib/types";

/** One method of a split payment, as typed (the last row's amount is computed). */
export type SplitRow = { key: string; method: PaymentMethod; amount: string; reference: string };

const MAX_ROWS = 10;

/** First two rows offered: cash then card, the usual case. */
export function initialSplitRows(): SplitRow[] {
  return [
    { key: crypto.randomUUID(), method: "especes", amount: "", reference: "" },
    { key: crypto.randomUUID(), method: "carte", amount: "", reference: "" },
  ];
}

/** Amount of each typed row in cents (all rows but the last). */
export function typedCents(rows: SplitRow[]): number[] {
  return rows.slice(0, -1).map((row) => Math.round(parseAmount(row.amount) * 100));
}

/**
 * Sale paid with several methods the same day. The last row takes the rest of
 * what is due, so the parts always add up to the amount to collect.
 */
export function SplitPaymentFields({
  rows,
  setRows,
  dueCents,
  onSingle,
}: {
  rows: SplitRow[];
  setRows: (rows: SplitRow[]) => void;
  dueCents: number;
  onSingle: () => void;
}) {
  const restCents = dueCents - typedCents(rows).reduce((sum, cents) => sum + cents, 0);
  const update = (key: string, patch: Partial<SplitRow>) =>
    setRows(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  return (
    <div className="split-payment">
      <p className="muted">À encaisser : {money(dueCents / 100)}</p>
      {rows.map((row, index) => {
        const last = index === rows.length - 1;
        return (
          <div key={row.key} className="three-col split-payment-row">
            <Field label={`Moyen ${index + 1}`}>
              <select
                value={row.method}
                onChange={(e) => {
                  const method = e.target.value as PaymentMethod;
                  update(row.key, {
                    method,
                    reference: method === "cheque" || method === "virement" ? row.reference : "",
                  });
                }}
              >
                <option value="especes">Espèces</option>
                <option value="carte">Carte</option>
                <option value="virement">Virement</option>
                <option value="cheque">Chèque</option>
                <option value="autre">Autre</option>
              </select>
            </Field>
            {last ? (
              <Field label="Montant (le reste)">
                <input readOnly value={money(Math.max(0, restCents) / 100)} />
              </Field>
            ) : (
              <Field label="Montant">
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={row.amount}
                  onChange={(e) => update(row.key, { amount: e.target.value })}
                />
              </Field>
            )}
            {row.method === "cheque" || row.method === "virement" ? (
              <Field label={row.method === "cheque" ? "N° du chèque" : "Référence du virement"}>
                <input value={row.reference} onChange={(e) => update(row.key, { reference: e.target.value })} />
              </Field>
            ) : (
              // Empty cell, so "Retirer" stays in the same column on every row.
              <div />
            )}
            {rows.length > 2 ? (
              <div className="split-payment-remove">
                <button type="button" className="text-btn" onClick={() => setRows(rows.filter((item) => item.key !== row.key))}>
                  Retirer
                </button>
              </div>
            ) : null}
          </div>
        );
      })}
      {/* Nothing due (e.g. a deposit now covers everything): say so rather than blame the amounts. */}
      {dueCents <= 0 ? (
        <p className="form-error" role="alert">
          Il n&apos;y a rien à encaisser : un seul moyen suffit.
        </p>
      ) : restCents <= 0 ? (
        <p className="form-error" role="alert">
          Les montants dépassent le total à encaisser.
        </p>
      ) : null}
      <div className="page-actions">
        {rows.length < MAX_ROWS ? (
          <button
            type="button"
            className="text-btn"
            onClick={() => setRows([...rows, { key: crypto.randomUUID(), method: "especes", amount: "", reference: "" }])}
          >
            Ajouter un moyen
          </button>
        ) : null}
        <button type="button" className="text-btn" onClick={onSingle}>
          Un seul moyen
        </button>
      </div>
    </div>
  );
}
