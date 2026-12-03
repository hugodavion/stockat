"use client";

import { Field } from "@/components/ui";
import type { SellerIdentity } from "@/lib/types";

/**
 * ID document of a private seller, required in the purchase register. Shared
 * by the purchase window and the lot purchase window.
 */
export function SellerIdFields({
  sellerId,
  onChange,
  onOpen,
  summary = "Acheté à un particulier ? Sa pièce d’identité (registre des achats)",
}: {
  sellerId: SellerIdentity;
  onChange: (value: SellerIdentity) => void;
  /** Called when the section is opened, to fill in a known seller's document. */
  onOpen: () => void;
  /** Title of the folded section (a deposit is not a purchase). */
  summary?: string;
}) {
  return (
    <details className="seller-id" open={Boolean(sellerId.documentNumber)}>
      <summary onClick={onOpen}>
        {summary}
      </summary>
      <div className="two-col">
        <Field label="Nature de la pièce">
          <select value={sellerId.documentType} onChange={(e) => onChange({ ...sellerId, documentType: e.target.value })}>
            <option value="">Choisir</option>
            <option>Carte d&apos;identité</option>
            <option>Passeport</option>
            <option>Permis de conduire</option>
            <option>Titre de séjour</option>
            <option>Autre</option>
          </select>
        </Field>
        <Field label="Numéro">
          <input value={sellerId.documentNumber} onChange={(e) => onChange({ ...sellerId, documentNumber: e.target.value })} />
        </Field>
        <Field label="Délivrée le">
          <input type="date" value={sellerId.documentDate} onChange={(e) => onChange({ ...sellerId, documentDate: e.target.value })} />
        </Field>
        <Field label="Par (autorité)">
          <input
            value={sellerId.documentAuthority}
            placeholder="Préfecture de..."
            onChange={(e) => onChange({ ...sellerId, documentAuthority: e.target.value })}
          />
        </Field>
      </div>
      <Field label="Date et lieu de naissance du vendeur">
        <input
          value={sellerId.birth ?? ""}
          placeholder="12/03/1958 à Lyon"
          onChange={(e) => onChange({ ...sellerId, birth: e.target.value })}
        />
      </Field>
      <p className="muted">
        Reprise automatiquement au prochain achat au même vendeur. L&apos;adresse vient de sa fiche.
      </p>
    </details>
  );
}
