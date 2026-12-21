"use client";

import { CategorySelect } from "@/components/CategorySelect";
import { Field } from "@/components/ui";
import { termsText } from "@/lib/consignment";
import { formatDate } from "@/lib/format";
import { categoriesOf } from "@/lib/rayons";
import { VAT_RATE_CHOICES } from "@/lib/vat";
import type { Party, Product, Settings } from "@/lib/types";
import type { ProductFormState, SetProductForm } from "@/components/product/productFormState";

/** Core identity, rayon/category, reference, pricing, and VAT fields of the article form. */
export function IdentityFields({
  form,
  setForm,
  existing,
  settings,
  products,
  parties,
  rayons,
  rayon,
  setRayon,
  referenceValue,
  setReferenceTouched,
  lastInRayon,
  referenceTakenBy,
}: {
  form: ProductFormState;
  setForm: SetProductForm;
  existing?: Product;
  settings?: Settings;
  products: Product[];
  parties: Party[];
  rayons: string[];
  rayon: string;
  setRayon: (next: string) => void;
  referenceValue: string;
  setReferenceTouched: (touched: boolean) => void;
  lastInRayon: { reference: string; name: string; createdAt: string } | null;
  referenceTakenBy?: Product;
}) {
  return (
    <>
      <Field label="Nom de l'article" hint="Écrit en grand sur l'étiquette prix.">
        <input
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          placeholder="Table de ferme en chêne"
          required
        />
      </Field>
      <div className="two-col">
        {rayons.length > 1 ? (
          <Field label="Rayon">
            <select
              value={rayon}
              onChange={(e) => {
                const next = e.target.value;
                setRayon(next);
                // Keep the category when it belongs to the new rayon, else take its first one.
                const choices = categoriesOf(next, settings, products);
                setForm((current) => ({
                  ...current,
                  category: choices.includes(current.category) ? current.category : (choices[0] ?? current.category),
                }));
              }}
            >
              {rayons.map((item) => {
                // A rayon with no category yet cannot hold the article: its categories are added in Réglages.
                const empty = !categoriesOf(item, settings, products).length;
                return (
                  <option key={item} value={item} disabled={empty && item !== rayon}>
                    {empty ? `${item} (aucune catégorie : à ajouter dans Réglages)` : item}
                  </option>
                );
              })}
            </select>
          </Field>
        ) : null}
        <Field label="Catégorie">
          <CategorySelect
            value={form.category}
            rayon={rayons.length > 1 ? rayon : undefined}
            onChange={(category) => setForm((current) => ({ ...current, category }))}
          />
        </Field>
        <Field
          label="Référence"
          hint={
            existing
              ? "Deux articles ne peuvent pas partager la même."
              : lastInRayon
                ? `Dernière référence : ${lastInRayon.reference} (${lastInRayon.name}), le ${formatDate(lastInRayon.createdAt)}.`
                : "Proposée automatiquement, vous pouvez la changer."
          }
        >
          <input
            value={referenceValue}
            onChange={(e) => {
              e.currentTarget.setCustomValidity("");
              setReferenceTouched(true);
              setForm({ ...form, reference: e.target.value });
            }}
            onInvalid={(e) => e.currentTarget.setCustomValidity("La référence est obligatoire.")}
            placeholder="ex. TBL-012"
            required
            autoComplete="off"
            aria-invalid={referenceTakenBy ? true : undefined}
          />
          {referenceTakenBy ? (
            <span className="form-error" role="alert">
              Déjà utilisée par « {referenceTakenBy.name} ».
            </span>
          ) : null}
        </Field>
      </div>
      <div className="two-col">
        <Field label="Prix de vente">
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            value={form.salePrice}
            onChange={(e) => setForm({ ...form, salePrice: e.target.value })}
            placeholder="0"
          />
        </Field>
        {existing?.consignment ? (
          <Field label="Dépôt-vente" hint="Les conditions se suivent dans l’onglet Dépôt-vente.">
            <input
              readOnly
              value={`${parties.find((item) => item.id === existing.consignment!.partyId)?.name ?? "Déposant"} · ${termsText(existing)}`}
            />
          </Field>
        ) : (
          <Field label="Prix d'achat">
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={form.purchasePrice}
              onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })}
              placeholder="0"
            />
          </Field>
        )}
      </div>
      {/* Not for a franchise shop (no VAT at all) nor a consigned piece (always the shop's VAT). */}
      {!settings?.vatExempt && !existing?.consignment ? (
        <Field
          label="TVA à la vente"
          hint={
            settings?.vatMarginScheme && form.vatChoice !== "boutique" && form.vatChoice !== "marge"
              ? "Saisissez le prix d'achat TTC de la facture ; la TVA récupérable est retirée pour la marge."
              : undefined
          }
        >
          <select value={form.vatChoice} onChange={(e) => setForm({ ...form, vatChoice: e.target.value })}>
            <option value="boutique">Comme la boutique</option>
            {settings?.vatMarginScheme || form.vatChoice === "marge" ? <option value="marge">Régime de la marge</option> : null}
            {/* A rate outside the usual list (e.g. imported) stays selectable. */}
            {!["boutique", "marge", ...VAT_RATE_CHOICES.map(String)].includes(form.vatChoice) ? (
              <option value={form.vatChoice}>TVA normale {form.vatChoice.replace(".", ",")} %</option>
            ) : null}
            {VAT_RATE_CHOICES.map((rate) => (
              <option key={rate} value={String(rate)}>
                TVA normale {String(rate).replace(".", ",")} %
              </option>
            ))}
          </select>
        </Field>
      ) : null}
    </>
  );
}
