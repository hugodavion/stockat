"use client";

import { useEffect, useState } from "react";
import { forgetPhoto, loadPhoto, MAX_PHOTOS, photoIdsOf, rememberPhoto } from "@/lib/photos";
import { cleanExtra } from "@/lib/customFields";
import { Button, Field, Modal } from "@/components/ui";
import { useInventoryContext } from "@/components/InventoryProvider";
import { CategorySelect } from "@/components/CategorySelect";
import { REASON_LABEL, TYPE_LABEL } from "@/lib/categories";
import { confirmAction } from "@/components/ConfirmHost";
import { bumpInventory, db } from "@/lib/db";
import { compressImage } from "@/lib/image";
import { formatDate, fromDateInput, money, newId, nowIso, parseAmount, parseQty, qty, toDateInput } from "@/lib/format";
import { normalizeReference } from "@/lib/reference";
import { nextRegisterNumber } from "@/lib/purchaseRegister";
import { suggestReference } from "@/lib/reference";
import { useInventory } from "@/hooks/useInventory";
import { buildRows, movementsOf, daysSince } from "@/lib/stock";
import { formatAge } from "@/lib/format-age";
import { nextStatus, STATUS_LABEL, STATUSES } from "@/lib/status";
import { termsText } from "@/lib/consignment";
import { settingsSnapshot } from "@/lib/movements";
import { VAT_RATE_CHOICES, vatChoiceOf, vatFieldsOf } from "@/lib/vat";
import type { Movement, Product, ProductStatus } from "@/lib/types";

const empty = {
  reference: "",
  name: "",
  description: "",
  category: "Autre",
  purchasePrice: "",
  salePrice: "",
  initialStock: "1",
  alertThreshold: "0",
  notes: "",
  extra: {} as Record<string, string>,
  status: "en_stock" as ProductStatus,
  widthCm: "",
  heightCm: "",
  depthCm: "",
  lengthCm: "",
  diameterCm: "",
  material: "",
  era: "",
  style: "",
  condition: "non_renseigne",
  storageLocation: "",
  provenance: "",
  supplierInvoiceNumber: "",
  /** "boutique", "marge" or a rate: see vatChoiceOf. */
  vatChoice: "boutique",
  recordPurchase: true,
  purchaseQuantity: "1",
  supplierId: "",
  purchaseDate: toDateInput(new Date().toISOString()),
};

type FormPhoto = { id: string; dataUrl: string; isNew: boolean };

function formFrom(product?: Product) {
  if (!product) return empty;
  return {
    reference: product.reference,
    name: product.name,
    description: product.description,
    category: product.category,
    purchasePrice: String(product.purchasePrice),
    salePrice: String(product.salePrice),
    vatChoice: vatChoiceOf(product),
    initialStock: String(product.initialStock),
    alertThreshold: String(product.alertThreshold),
    notes: product.notes,
    extra: { ...(product.extra ?? {}) },
    status: product.status ?? "en_stock",
    widthCm: product.widthCm == null ? "" : String(product.widthCm),
    heightCm: product.heightCm == null ? "" : String(product.heightCm),
    depthCm: product.depthCm == null ? "" : String(product.depthCm),
    lengthCm: product.lengthCm == null ? "" : String(product.lengthCm),
    diameterCm: product.diameterCm == null ? "" : String(product.diameterCm),
    material: product.material ?? "",
    era: product.era ?? "",
    style: product.style ?? "",
    condition: product.condition ?? "non_renseigne",
    storageLocation: product.storageLocation ?? "",
    provenance: product.provenance ?? "",
    supplierInvoiceNumber: product.supplierInvoiceNumber ?? "",
    recordPurchase: false,
    purchaseQuantity: "1",
    supplierId: "",
    purchaseDate: toDateInput(new Date().toISOString()),
  };
}

export function ProductForm() {
  const {
    productOpen, productId, closeProduct, openMovement, openAdjust,
    openReservation, openRestoration, openLabel,
  } = useInventoryContext();
  const { products, movements, rows, parties } = useInventory();
  if (!productOpen) return null;
  const existing = productId ? products.find((item) => item.id === productId) : undefined;
  return (
    <ProductFormInner
      key={productId ?? "new"}
      existing={existing}
      closeProduct={closeProduct}
      openMovement={openMovement}
      openAdjust={openAdjust}
      openReservation={openReservation}
      openRestoration={openRestoration}
      openLabel={openLabel}
      products={products}
      parties={parties}
      history={productId ? movementsOf(productId, movements).slice(0, 8) : []}
      row={
        rows.find((item) => item.id === productId) ??
        buildRows(products, movements, true).find((item) => item.id === productId)
      }
    />
  );
}

function ProductFormInner({
  existing,
  closeProduct,
  openMovement,
  openAdjust,
  openReservation,
  openRestoration,
  openLabel,
  products,
  parties,
  history,
  row,
}: {
  existing?: Product;
  closeProduct: () => void;
  openMovement: ReturnType<typeof useInventoryContext>["openMovement"];
  openAdjust: (id: string) => void;
  openReservation: (id: string) => void;
  openRestoration: (id: string) => void;
  openLabel: (id: string) => void;
  products: Product[];
  parties: ReturnType<typeof useInventory>["parties"];
  history: ReturnType<typeof movementsOf>;
  row?: ReturnType<typeof useInventory>["rows"][number];
}) {
  const { settings } = useInventory();
  const customFields = settings?.customFields ?? [];
  const [form, setForm] = useState(() => formFrom(existing));
  // New article: the reference is suggested from the category until the shop types one.
  const [referenceTouched, setReferenceTouched] = useState(Boolean(existing));
  const suggestedReference = suggestReference(
    form.category,
    products.map((item) => item.reference),
  );
  const referenceValue = referenceTouched ? form.reference : suggestedReference;
  const [photos, setPhotos] = useState<FormPhoto[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Photos existantes : chargees a l'ouverture (une ancienne photo integree
  // devient la photo principale de la galerie a l'enregistrement).
  useEffect(() => {
    if (!existing) return;
    let alive = true;
    const ids = photoIdsOf(existing);
    void Promise.all(ids.map((id) => loadPhoto(id).then((dataUrl) => ({ id, dataUrl })))).then((loaded) => {
      if (!alive) return;
      const list: FormPhoto[] = loaded
        .filter((item): item is { id: string; dataUrl: string } => Boolean(item.dataUrl))
        .map((item) => ({ ...item, isNew: false }));
      if (!ids.length && existing.photo) list.push({ id: newId(), dataUrl: existing.photo, isNew: true });
      setPhotos(list);
    });
    return () => {
      alive = false;
    };
  }, [existing]);

  async function onPhotos(files: FileList | null | undefined) {
    if (!files?.length) return;
    const room = MAX_PHOTOS - photos.length;
    if (room <= 0) {
      setError(`${MAX_PHOTOS} photos maximum par article.`);
      return;
    }
    try {
      const added: FormPhoto[] = [];
      for (const file of Array.from(files).slice(0, room)) {
        added.push({ id: newId(), dataUrl: await compressImage(file), isNew: true });
      }
      setPhotos((current) => [...current, ...added].slice(0, MAX_PHOTOS));
      setError(files.length > room ? `${MAX_PHOTOS} photos maximum : les suivantes n'ont pas été ajoutées.` : "");
    } catch {
      setError("Impossible de lire la photo.");
    }
  }

  function makeMain(id: string) {
    setPhotos((current) => {
      const picked = current.find((item) => item.id === id);
      return picked ? [picked, ...current.filter((item) => item.id !== id)] : current;
    });
  }

  /** Ajoute les nouvelles photos et retire celles enlevees de la galerie. */
  async function writePhotos(productId: string, stamp: string) {
    const keep = new Set(photos.map((item) => item.id));
    const removed = existing ? photoIdsOf(existing).filter((id) => !keep.has(id)) : [];
    for (const photo of photos.filter((item) => item.isNew)) {
      await db.photos.put({ id: photo.id, productId, dataUrl: photo.dataUrl, createdAt: stamp });
    }
    if (removed.length) await db.photos.bulkDelete(removed);
    removed.forEach(forgetPhoto);
  }

  async function save() {
    const name = form.name.trim();
    if (!name) {
      setError("Le nom est obligatoire.");
      return;
    }
    const reference = normalizeReference(referenceValue);
    if (!reference) {
      setError("La référence est obligatoire.");
      return;
    }
    const duplicate = products.some(
      (item) => normalizeReference(item.reference) === reference && item.id !== existing?.id,
    );
    if (duplicate) {
      setError("Cette référence existe déjà.");
      return;
    }
    const purchasePrice = parseAmount(form.purchasePrice);
    const salePrice = parseAmount(form.salePrice);
    if (purchasePrice < 0 || salePrice < 0 || (!form.purchasePrice.trim() && !form.salePrice.trim())) {
      setError("Les prix doivent être des nombres positifs ou nuls.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const stamp = nowIso();
      const payload: Product = {
        id: existing?.id ?? newId(),
        reference,
        referenceNormalized: reference.trim().replace(/\s+/g, " ").toLocaleLowerCase("fr"),
        name,
        description: form.description.trim(),
        category: form.category,
        purchasePrice,
        salePrice,
        initialStock: existing && history.length > 0
          ? existing.initialStock
          : !existing && form.recordPurchase
            ? 0
            : Math.max(0, parseQty(form.initialStock)),
        alertThreshold: Math.max(0, parseQty(form.alertThreshold)),
        photo: null,
        photoIds: photos.map((item) => item.id),
        extra: cleanExtra(form.extra, customFields),
        notes: form.notes.trim(),
        widthCm: form.widthCm.trim() ? parseAmount(form.widthCm) : null,
        heightCm: form.heightCm.trim() ? parseAmount(form.heightCm) : null,
        depthCm: form.depthCm.trim() ? parseAmount(form.depthCm) : null,
        lengthCm: form.lengthCm.trim() ? parseAmount(form.lengthCm) : null,
        diameterCm: form.diameterCm.trim() ? parseAmount(form.diameterCm) : null,
        material: form.material.trim(),
        era: form.era.trim(),
        style: form.style.trim(),
        condition: form.condition as Product["condition"],
        storageLocation: form.storageLocation.trim(),
        provenance: form.provenance.trim(),
        supplierInvoiceNumber: form.supplierInvoiceNumber.trim(),
        status: nextStatus(
          form.status,
          existing && history.length > 0
            ? row?.available ?? existing.initialStock
            : !existing && form.recordPurchase
              ? Math.max(0, parseQty(form.purchaseQuantity))
              : Math.max(0, parseQty(form.initialStock)),
        ),
        // Deposit terms are not edited here; keep them (and their payout) as they are.
        consignment: existing?.consignment,
        // Own VAT rate and scheme; "comme la boutique" stores neither.
        ...vatFieldsOf(form.vatChoice),
        archived: existing?.archived ?? 0,
        createdAt: existing?.createdAt ?? stamp,
        updatedAt: stamp,
      };
      if (!existing && form.recordPurchase) {
        const quantity = parseQty(form.purchaseQuantity);
        if (quantity <= 0) throw new Error("La quantité achetée doit être supérieure à zéro.");
        const supplier = form.supplierId ? parties.find((item) => item.id === form.supplierId) : undefined;
        const movement: Movement = {
          id: newId(),
          productId: payload.id,
          type: "entree",
          reason: "achat",
          quantity,
          unitPrice: purchasePrice,
          unitPriceCents: Math.round(purchasePrice * 100),
          unitCost: purchasePrice,
          unitCostCents: Math.round(purchasePrice * 100),
          date: fromDateInput(form.purchaseDate),
          party: supplier?.name ?? "",
          partyId: supplier?.id,
          partyAddress: supplier?.address ?? "",
          partyPhone: supplier?.phone ?? "",
          partyEmail: supplier?.email ?? "",
          note: form.supplierInvoiceNumber.trim()
            ? `Facture fournisseur ${form.supplierInvoiceNumber.trim()}`
            : "",
          ...settingsSnapshot(settings ?? undefined),
          createdAt: stamp,
          updatedAt: stamp,
          migrationQuality: "exact",
        };
        await db.transaction("rw", db.products, db.movements, db.photos, async () => {
          await writePhotos(payload.id, stamp);
          await db.products.add(payload);
          // Read inside the transaction so two purchases can never get the same register number.
          movement.registerNumber = nextRegisterNumber(await db.movements.toArray());
          await db.movements.add(movement);
        });
      } else {
        await db.transaction("rw", db.products, db.photos, async () => {
          await writePhotos(payload.id, stamp);
          await db.products.put(payload);
        });
      }
      for (const photo of photos) rememberPhoto(photo.id, photo.dataUrl);
      bumpInventory();
      closeProduct();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’enregistrer l’article.");
      setBusy(false);
    }
  }

  async function toggleArchive() {
    if (!existing) return;
    const archiving = existing.archived !== 1;
    if (
      !(await confirmAction({
        title: archiving ? "Archiver cet article" : "Restaurer cet article",
        text: archiving
          ? "Il disparaîtra du catalogue actif. Son historique restera conservé."
          : "L’article réapparaîtra dans le catalogue actif.",
        confirmLabel: archiving ? "Archiver" : "Restaurer",
        danger: archiving,
      }))
    ) {
      return;
    }
    await db.products.update(existing.id, { archived: archiving ? 1 : 0, updatedAt: nowIso() });
    bumpInventory();
    closeProduct();
  }

  return (
    <Modal
      open
      onClose={closeProduct}
      wide
      title={existing ? existing.name : "Nouvel article"}
      subtitle={
        existing
          ? "Le stock disponible se recalcule a partir du journal."
          : "La fiche décrit le meuble. Le stock viendra ensuite des achats et des ventes."
      }
    >
      <form
        className="form-grid"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="photo-field">
          {photos[0] ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photos[0].dataUrl} alt="" className="photo-preview" />
          ) : (
            <div className="photo-placeholder">Pas de photo</div>
          )}
          {photos.length > 1 ? (
            <ul className="photo-thumbs" aria-label="Autres photos">
              {photos.slice(1).map((photo, index) => (
                <li key={photo.id}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo.dataUrl} alt={`Photo ${index + 2}`} />
                  <span className="photo-thumb-actions">
                    <button type="button" className="text-btn" onClick={() => makeMain(photo.id)}>
                      Principale
                    </button>
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() => setPhotos((current) => current.filter((item) => item.id !== photo.id))}
                    >
                      Retirer
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {photos.length < MAX_PHOTOS ? (
            <label className="btn btn-secondary photo-btn">
              {photos.length ? "Ajouter des photos" : "Ajouter une photo"}
              <input
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(event) => {
                  void onPhotos(event.target.files);
                  event.target.value = "";
                }}
              />
            </label>
          ) : null}
          {photos[0] ? (
            <button type="button" className="text-btn" onClick={() => setPhotos((current) => current.slice(1))}>
              Retirer la photo principale
            </button>
          ) : null}
          <small className="muted">
            {photos.length}/{MAX_PHOTOS} photos
          </small>
        </div>

        <div className="form-fields">
          <Field label="Nom du meuble" hint="Écrit en grand sur l'étiquette prix.">
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Table de ferme en chêne"
              required
            />
          </Field>
          <div className="two-col">
            <Field label="Catégorie">
              <CategorySelect
                value={form.category}
                onChange={(category) => setForm((current) => ({ ...current, category }))}
              />
            </Field>
            <Field
              label="Référence"
              hint={existing ? "Deux articles ne peuvent pas partager la même." : "Proposée automatiquement, vous pouvez la changer."}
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
              />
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
          {!existing ? (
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
                  <Field label="Date d’achat"><input type="date" value={form.purchaseDate} onChange={(e) => setForm({ ...form, purchaseDate: e.target.value })} /></Field>
                </div>
              ) : null}
            </section>
          ) : null}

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
        </div>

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

        {error ? <p className="form-error">{error}</p> : null}

        <footer className="modal-actions">
          {existing ? (
            <>
              <Button
                type="button"
                variant="entry"
                onClick={() => {
                  closeProduct();
                  openMovement({ type: "entree", productId: existing.id, reason: "achat" });
                }}
              >
                Achat
              </Button>
              <Button type="button" variant="secondary" disabled={(row?.sellable ?? row?.available ?? 0) <= 0} onClick={() => { closeProduct(); openReservation(existing.id); }}>
                Réserver
              </Button>
              <Button type="button" variant="secondary" onClick={() => { closeProduct(); openRestoration(existing.id); }}>
                Restauration
              </Button>
              <Button type="button" variant="ghost" onClick={() => { closeProduct(); openLabel(existing.id); }}>
                Étiquette
              </Button>
              <Button
                type="button"
                variant="exit"
                onClick={() => {
                  closeProduct();
                  openMovement({ type: "sortie", productId: existing.id, reason: "vente" });
                }}
              >
                Vente
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  closeProduct();
                  openAdjust(existing.id);
                }}
              >
                Corriger le stock
              </Button>
              <Button type="button" variant="ghost" onClick={() => void toggleArchive()}>
                {existing.archived === 1 ? "Restaurer" : "Archiver"}
              </Button>
            </>
          ) : (
            <span />
          )}
          <Button type="submit" disabled={busy}>
            Enregistrer
          </Button>
        </footer>
      </form>
    </Modal>
  );
}
