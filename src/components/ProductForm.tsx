"use client";

import { useEffect, useState } from "react";
import { loadPhoto, MAX_PHOTOS, photoIdsOf } from "@/lib/photos";
import { Modal } from "@/components/ui";
import { useInventoryContext } from "@/components/InventoryProvider";
import { confirmAction } from "@/components/ConfirmHost";
import { compressImage } from "@/lib/image";
import { newId } from "@/lib/format";
import { lastReference, nextReference, referenceOwner } from "@/lib/reference";
import { rayonList, rayonOf } from "@/lib/rayons";
import { useInventory } from "@/hooks/useInventory";
import { parseAmount } from "@/lib/format";
import { useWebSync } from "@/components/WebSyncProvider";
import { buildRows, movementsOf } from "@/lib/stock";
import { saveProductForm, setProductArchived } from "@/lib/productSave";
import type { Product } from "@/lib/types";
import { formFrom, type FormPhoto } from "@/components/product/productFormState";
import { PhotoField } from "@/components/product/PhotoField";
import { IdentityFields } from "@/components/product/IdentityFields";
import { PurchaseBlock } from "@/components/product/PurchaseBlock";
import { DescriptionSection } from "@/components/product/DescriptionSection";
import { StockSection } from "@/components/product/StockSection";
import { StockSummary } from "@/components/product/StockSummary";
import { ProductFormActions } from "@/components/product/ProductFormActions";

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
  const { config: webSyncConfig } = useWebSync();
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
  // Shown while typing; the save still refuses a duplicate.
  const referenceTakenBy = referenceOwner(products, referenceValue, existing?.id);
  const [photos, setPhotos] = useState<FormPhoto[]>([]);
  // Block saving until existing photos finish loading, otherwise syncPhotos would wipe them.
  const [photosLoaded, setPhotosLoaded] = useState(() => !existing);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Load existing photos on open (a legacy inline photo becomes the main gallery photo on save).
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

  async function save() {
    if (!photosLoaded) return;
    setBusy(true);
    setError("");
    try {
      await saveProductForm({
        form,
        referenceValue,
        existing,
        products,
        parties,
        historyCount: history.length,
        availableStock: row?.available,
        settings: settings ?? undefined,
        photos,
        customFields,
      });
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
    await setProductArchived(existing.id, archiving);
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
          <IdentityFields
            form={form}
            setForm={setForm}
            existing={existing}
            settings={settings ?? undefined}
            products={products}
            parties={parties}
            rayons={rayons}
            rayon={rayon}
            setRayon={setRayon}
            referenceValue={referenceValue}
            setReferenceTouched={setReferenceTouched}
            lastInRayon={lastInRayon}
            referenceTakenBy={referenceTakenBy}
          />
          {!existing ? <PurchaseBlock form={form} setForm={setForm} parties={parties} /> : null}
          <DescriptionSection form={form} setForm={setForm} existing={existing} customFields={customFields} />
          <StockSection form={form} setForm={setForm} existing={existing} history={history} />
          {webSyncConfig?.enabled ? (
            <label className="check">
              <input
                type="checkbox"
                checked={form.webPublished}
                disabled={!form.webPublished && parseAmount(form.salePrice) <= 0}
                onChange={(event) => setForm((prev) => ({ ...prev, webPublished: event.target.checked }))}
              />
              <span>
                Publier sur le site web
                {parseAmount(form.salePrice) <= 0 ? " (indiquez un prix de vente > 0 €)" : ""}
              </span>
            </label>
          ) : null}
        </div>

        <StockSummary row={row} history={history} />

        {error ? <p className="form-error">{error}</p> : null}

        <ProductFormActions
          existing={existing}
          row={row}
          busy={busy}
          photosLoaded={photosLoaded}
          closeProduct={closeProduct}
          openMovement={openMovement}
          openAdjust={openAdjust}
          openReservation={openReservation}
          openRestoration={openRestoration}
          openLabel={openLabel}
          onToggleArchive={() => void toggleArchive()}
        />
      </form>
    </Modal>
  );
}
