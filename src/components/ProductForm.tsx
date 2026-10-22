"use client";

import { useState } from "react";
import { Button, Field, Modal } from "@/components/ui";
import { useInventoryContext } from "@/components/InventoryProvider";
import { CATEGORIES, REASON_LABEL, TYPE_LABEL } from "@/lib/categories";
import { confirmAction } from "@/components/ConfirmHost";
import { bumpInventory, db } from "@/lib/db";
import { compressImage } from "@/lib/image";
import { formatDate, fromDateInput, money, newId, nowIso, parseAmount, parseQty, qty, toDateInput } from "@/lib/format";
import { normalizeReference } from "@/lib/assistant/parse";
import { useInventory } from "@/hooks/useInventory";
import { buildRows, movementsOf } from "@/lib/stock";
import { nextStatus, STATUS_LABEL, STATUSES } from "@/lib/status";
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
  photo: null as string | null,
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
  recordPurchase: true,
  purchaseQuantity: "1",
  supplierId: "",
  purchaseDate: toDateInput(new Date().toISOString()),
};

function formFrom(product?: Product) {
  if (!product) return empty;
  return {
    reference: product.reference,
    name: product.name,
    description: product.description,
    category: product.category,
    purchasePrice: String(product.purchasePrice),
    salePrice: String(product.salePrice),
    initialStock: String(product.initialStock),
    alertThreshold: String(product.alertThreshold),
    notes: product.notes,
    photo: product.photo,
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
  const [form, setForm] = useState(() => formFrom(existing));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    try {
      const photo = await compressImage(file);
      setForm((prev) => ({ ...prev, photo }));
    } catch {
      setError("Impossible de lire la photo.");
    }
  }

  async function save() {
    const name = form.name.trim();
    if (!name) {
      setError("Le nom est obligatoire.");
      return;
    }
    const reference = normalizeReference(form.reference);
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
        photo: form.photo,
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
          createdAt: stamp,
          updatedAt: stamp,
          migrationQuality: "exact",
        };
        await db.transaction("rw", db.products, db.movements, async () => {
          await db.products.add(payload);
          await db.movements.add(movement);
        });
      } else {
        await db.products.put(payload);
      }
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
          {form.photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={form.photo} alt="" className="photo-preview" />
          ) : (
            <div className="photo-placeholder">Pas de photo</div>
          )}
          <label className="btn btn-secondary photo-btn">
            Ajouter une photo
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => void onPhoto(event.target.files?.[0])}
            />
          </label>
        </div>

        <div className="form-fields">
          <div className="two-col">
            <Field label="Référence" hint="Vous la saisissez. Deux articles ne peuvent pas partager la même.">
              <input
                value={form.reference}
                onChange={(e) => {
                  e.currentTarget.setCustomValidity("");
                  setForm({ ...form, reference: e.target.value });
                }}
                onInvalid={(e) => e.currentTarget.setCustomValidity("La référence est obligatoire.")}
                placeholder="ex. TBL-012"
                required
                autoComplete="off"
              />
            </Field>
            <Field label="Categorie">
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              >
                {CATEGORIES.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Nom / description">
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Table de ferme en chene"
              required
            />
          </Field>
          <Field label="Details">
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Essence, dimensions, etat..."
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
          <div className="two-col">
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
          </div>
          <div className="two-col">
            <Field
              label="Stock d’ouverture"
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
              label="Seuil d'alerte"
              hint="0 = pas d'alerte. Mettez 2 pour un lot, afin d'etre prevenu quand il n'en reste plus qu'un."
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
          <Field label="Statut" hint="Vendu se met tout seul quand le disponible passe a zero.">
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
          <Field label="Notes internes">
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </Field>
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
