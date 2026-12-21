/** State of the article form (ProductForm): empty values and values read from a product. */
import { toDateInput } from "@/lib/format";
import { vatChoiceOf } from "@/lib/vat";
import type { Product, ProductStatus } from "@/lib/types";
import type { Dispatch, SetStateAction } from "react";

export const empty = {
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
  webPublished: false,
};

export type FormPhoto = { id: string; dataUrl: string; isNew: boolean };

export function formFrom(product?: Product) {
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
    webPublished: product.webPublished === true,
  };
}

/** Values of the article form, as typed. */
export type ProductFormState = ReturnType<typeof formFrom>;
export type SetProductForm = Dispatch<SetStateAction<ProductFormState>>;
