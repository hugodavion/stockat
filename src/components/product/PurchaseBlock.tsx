"use client";

import { Field } from "@/components/ui";
import type { ProductFormState, SetProductForm } from "@/components/product/productFormState";
import type { Party } from "@/lib/types";

/** New article only: record its purchase in the same step. */
export function PurchaseBlock({
  form,
  setForm,
  parties,
}: {
  form: ProductFormState;
  setForm: SetProductForm;
  parties: Party[];
}) {
  return (
    <section className="purchase-block">
      <label className="check-line">
        <input type="checkbox" checked={form.recordPurchase} onChange={(e) => setForm({ ...form, recordPurchase: e.target.checked })} />
        <span><strong>Enregistrer l’achat maintenant</strong><small>Crée la fiche et son entrée de stock en une seule opération.</small></span>
      </label>
      {form.recordPurchase ? (
        <div className="three-col">
          <Field label="Quantité achetée"><input type="number" min="1" step="1" value={form.purchaseQuantity} onChange={(e) => setForm({ ...form, purchaseQuantity: e.target.value })} /></Field>
          <Field label="Fournisseur">
            <select value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}>
              <option value="">Non renseigné</option>
              {parties.filter((party) => party.kind === "fournisseur").map((party) => <option key={party.id} value={party.id}>{party.name}</option>)}
            </select>
          </Field>
          <Field label="Date d’achat"><input type="date" required value={form.purchaseDate} onChange={(e) => setForm({ ...form, purchaseDate: e.target.value })} /></Field>
        </div>
      ) : null}
    </section>
  );
}
