"use client";

import { Field } from "@/components/ui";
import { STATUS_LABEL, STATUSES } from "@/lib/status";
import type { Movement, Product, ProductStatus } from "@/lib/types";
import type { ProductFormState, SetProductForm } from "@/components/product/productFormState";

/** "Stock et suivi": opening stock, alert threshold, status, storage and notes. */
export function StockSection({
  form,
  setForm,
  existing,
  history,
}: {
  form: ProductFormState;
  setForm: SetProductForm;
  existing?: Product;
  history: Movement[];
}) {
  return (
    <details className="form-more">
      <summary>Stock et suivi</summary>
    <div className="two-col">
      <Field
        label="Quantité déjà en stock"
        hint={
          existing && history.length > 0
            ? "Verrouillé après le premier mouvement. Utilisez une correction d’inventaire."
            : form.recordPurchase
              ? "Le stock viendra de l’achat enregistré ci-dessous."
              : "Quantité disponible avant le premier mouvement."
        }
      >
        <input
          type="number"
          inputMode="numeric"
          min="0"
          step="1"
          value={form.initialStock}
          disabled={Boolean(existing && history.length > 0) || (!existing && form.recordPurchase)}
          onChange={(e) => setForm({ ...form, initialStock: e.target.value })}
        />
      </Field>
      <Field
        label="Alerte de stock bas"
        hint="0 = pas d'alerte. Mettez 2 pour un lot, afin d'être prévenu quand il n'en reste plus qu'un."
      >
        <input
          type="number"
          inputMode="numeric"
          min="0"
          step="1"
          value={form.alertThreshold}
          onChange={(e) => setForm({ ...form, alertThreshold: e.target.value })}
        />
      </Field>
    </div>
    <Field label="Statut" hint="Passe tout seul à « Vendu » quand il n’en reste plus.">
      <select
        value={form.status}
        onChange={(e) => setForm({ ...form, status: e.target.value as ProductStatus })}
      >
        {form.status === "vendu" ? <option value="vendu">Vendu, déterminé par le stock</option> : null}
        {STATUSES.filter((item) => item !== "vendu").map((item) => (
          <option key={item} value={item}>
            {STATUS_LABEL[item]}
          </option>
        ))}
      </select>
    </Field>
    <div className="two-col">
      <Field label="Emplacement">
        <input value={form.storageLocation} onChange={(e) => setForm({ ...form, storageLocation: e.target.value })} placeholder="Boutique, réserve A2..." />
      </Field>
    </div>
    <div className="two-col">
      <Field label="Provenance">
        <input value={form.provenance} onChange={(e) => setForm({ ...form, provenance: e.target.value })} />
      </Field>
      <Field label="N° facture fournisseur">
        <input value={form.supplierInvoiceNumber} onChange={(e) => setForm({ ...form, supplierInvoiceNumber: e.target.value })} />
      </Field>
    </div>
    <Field label="Notes internes">
      <textarea
        rows={2}
        value={form.notes}
        onChange={(e) => setForm({ ...form, notes: e.target.value })}
      />
    </Field>
    </details>
  );
}
