"use client";

import { useEffect, useState } from "react";
import { forgetPhoto, loadPhoto, MAX_PHOTOS, photoIdsOf, rememberPhoto } from "@/lib/photos";
import { cleanExtra } from "@/lib/customFields";
import { Button, Field, Modal } from "@/components/ui";
import { useInventoryContext } from "@/components/InventoryProvider";
import { CategorySelect } from "@/components/CategorySelect";
import { confirmAction } from "@/components/ConfirmHost";
import { bumpInventory, db } from "@/lib/db";
import { compressImage } from "@/lib/image";
import { formatDate, fromDateInput, newId, nowIso, parseAmount, parseQty } from "@/lib/format";
import { lastReference, nextReference, normalizeReference, referenceOwner } from "@/lib/reference";
import { categoriesOf, rayonList, rayonOf } from "@/lib/rayons";
import { nextRegisterNumber } from "@/lib/purchaseRegister";
import { useInventory } from "@/hooks/useInventory";
import { buildRows, movementsOf } from "@/lib/stock";
import { nextStatus } from "@/lib/status";
import { termsText } from "@/lib/consignment";
import { settingsSnapshot } from "@/lib/movements";
import { VAT_RATE_CHOICES, vatFieldsOf } from "@/lib/vat";
import type { Movement, Product } from "@/lib/types";
import { formFrom, type FormPhoto } from "@/components/product/productFormState";
import { PhotoField } from "@/components/product/PhotoField";
import { PurchaseBlock } from "@/components/product/PurchaseBlock";
import { DescriptionSection } from "@/components/product/DescriptionSection";
import { StockSection } from "@/components/product/StockSection";
import { StockSummary } from "@/components/product/StockSummary";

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
  // Rayon chosen first when the shop has several; it narrows the categories.
  const rayons = rayonList(settings);
  const [rayon, setRayon] = useState(() => rayonOf(form.category, settings));
  // The suggestion follows the shop's own numbering in the article's rayon ("M245" -> "M246").
  const suggestedReference = nextReference(products, rayon, form.category, settings);
  const referenceValue = referenceTouched ? form.reference : suggestedReference;
  const lastInRayon = existing ? null : lastReference(products, rayon, settings);
  // Said while typing; the save still refuses a duplicate.
  const referenceTakenBy = referenceOwner(products, referenceValue, existing?.id);
  const [photos, setPhotos] = useState<FormPhoto[]>([]);
  // Block saving until existing photos finish loading, otherwise writePhotos would wipe them.
  const [photosLoaded, setPhotosLoaded] = useState(() => !existing);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Photos existantes : chargees a l'ouverture (une ancienne photo integree
  // devient la photo principale de la galerie a l'enregistrement).
  useEffect(() => {
    if (!existing) return;
    let alive = true;
    const ids = photoIdsOf(existing);
    void Promise.all(ids.map((id) => loadPhoto(id).then((dataUrl) => ({ id, dataUrl }))))
      .then((loaded) => {
        if (!alive) return;
        const list: FormPhoto[] = loaded
          .filter((item): item is { id: string; dataUrl: string } => Boolean(item.dataUrl))
          .map((item) => ({ ...item, isNew: false }));
        if (!ids.length && existing.photo) list.push({ id: newId(), dataUrl: existing.photo, isNew: true });
        setPhotos(list);
      })
      .finally(() => {
        if (alive) setPhotosLoaded(true);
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
    if (!photosLoaded) return;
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
        const purchaseDate = fromDateInput(form.purchaseDate);
        if (!purchaseDate || Number.isNaN(new Date(purchaseDate).getTime())) {
          throw new Error("Indiquez une date d’achat valide.");
        }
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
          date: purchaseDate,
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
          : "La fiche décrit l'article. Le stock viendra ensuite des achats et des ventes."
      }
    >
      <form
        className="form-grid"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <PhotoField photos={photos} setPhotos={setPhotos} onPhotos={onPhotos} makeMain={makeMain} />

        <div className="form-fields">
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
          {!existing ? <PurchaseBlock form={form} setForm={setForm} parties={parties} /> : null}

          <DescriptionSection form={form} setForm={setForm} existing={existing} customFields={customFields} />

          <StockSection form={form} setForm={setForm} existing={existing} history={history} />
        </div>

        <StockSummary row={row} history={history} />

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
          <Button type="submit" disabled={busy || !photosLoaded}>
            Enregistrer
          </Button>
        </footer>
      </form>
    </Modal>
  );
}
