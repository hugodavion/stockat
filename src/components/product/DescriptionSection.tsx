"use client";

import { Field } from "@/components/ui";
import type { ProductFormState, SetProductForm } from "@/components/product/productFormState";
import type { CustomField, Product } from "@/lib/types";

/** "Description et caractéristiques": dimensions, material, era, condition and custom fields. */
export function DescriptionSection({
  form,
  setForm,
  existing,
  customFields,
}: {
  form: ProductFormState;
  setForm: SetProductForm;
  existing?: Product;
  customFields: CustomField[];
}) {
  return (
    <details className="form-more" open={Boolean(existing)}>
      <summary>Description et caractéristiques</summary>
      <Field label="Description" hint="Facultatif : quelques mots sur le meuble (peut aller sur l'étiquette).">
        <textarea
          rows={2}
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          placeholder="Belle patine d'origine, tiroirs d'époque…"
        />
      </Field>
    <div className="three-col">
      <Field label="Matière">
        <input value={form.material} onChange={(e) => setForm({ ...form, material: e.target.value })} placeholder="Chêne, rotin, laiton..." />
      </Field>
      <Field label="Style">
        <input value={form.style} onChange={(e) => setForm({ ...form, style: e.target.value })} placeholder="Art déco, industriel..." />
      </Field>
      <Field label="Époque">
        <input value={form.era} onChange={(e) => setForm({ ...form, era: e.target.value })} placeholder="Années 1950..." />
      </Field>
    </div>
    <div className="three-col">
      <Field label="Largeur (cm)">
        <input type="number" min="0" step="0.1" value={form.widthCm} onChange={(e) => setForm({ ...form, widthCm: e.target.value })} />
      </Field>
      <Field label="Hauteur (cm)">
        <input type="number" min="0" step="0.1" value={form.heightCm} onChange={(e) => setForm({ ...form, heightCm: e.target.value })} />
      </Field>
      <Field label="Profondeur (cm)">
        <input type="number" min="0" step="0.1" value={form.depthCm} onChange={(e) => setForm({ ...form, depthCm: e.target.value })} />
      </Field>
    </div>
    <div className="two-col">
      <Field label="Longueur (cm)">
        <input type="number" min="0" step="0.1" value={form.lengthCm} onChange={(e) => setForm({ ...form, lengthCm: e.target.value })} />
      </Field>
      <Field label="Diamètre (cm)">
        <input type="number" min="0" step="0.1" value={form.diameterCm} onChange={(e) => setForm({ ...form, diameterCm: e.target.value })} />
      </Field>
    </div>
    <div className="two-col">
      <Field label="État">
        <select value={form.condition} onChange={(e) => setForm({ ...form, condition: e.target.value })}>
          <option value="non_renseigne">Non renseigné</option>
          <option value="excellent">Excellent</option>
          <option value="bon">Bon</option>
          <option value="usage">Traces d’usage</option>
          <option value="a_restaurer">À restaurer</option>
          <option value="restaure">Restauré</option>
        </select>
      </Field>
    </div>
    {customFields.length ? (
      <div className="two-col custom-fields">
        {customFields.map((field) => (
          <Field key={field.id} label={field.label}>
            <input
              value={form.extra[field.id] ?? ""}
              maxLength={200}
              onChange={(e) =>
                setForm((current) => ({ ...current, extra: { ...current.extra, [field.id]: e.target.value } }))
              }
            />
          </Field>
        ))}
      </div>
    ) : null}
    </details>
  );
}
