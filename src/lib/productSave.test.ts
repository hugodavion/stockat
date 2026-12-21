import { beforeEach, describe, expect, it } from "vitest";
import { resetAll } from "@/lib/backup";
import { db } from "@/lib/db";
import { saveProductForm, saveProductFormLan, setProductArchived } from "@/lib/productSave";
import { loadPhoto } from "@/lib/photos";
import { empty, formFrom } from "@/components/product/productFormState";

describe("saveProductForm", () => {
  beforeEach(async () => {
    await resetAll();
  });

  it("rejects missing name, duplicate reference, and empty prices", async () => {
    await expect(
      saveProductForm({
        form: { ...empty, name: "   ", salePrice: "50" },
        referenceValue: "TBL-001",
        products: [],
        parties: [],
        historyCount: 0,
        photos: [],
        customFields: [],
      }),
    ).rejects.toThrow("Le nom est obligatoire.");

    await expect(
      saveProductForm({
        form: { ...empty, name: "Table", purchasePrice: "", salePrice: "" },
        referenceValue: "TBL-001",
        products: [],
        parties: [],
        historyCount: 0,
        photos: [],
        customFields: [],
      }),
    ).rejects.toThrow("Les prix doivent être des nombres positifs ou nuls.");

    const created = await saveProductForm({
      form: { ...empty, name: "Table", salePrice: "120", recordPurchase: false },
      referenceValue: "TBL-001",
      products: [],
      parties: [],
      historyCount: 0,
      photos: [],
      customFields: [],
    });

    await expect(
      saveProductForm({
        form: { ...empty, name: "Chaise", salePrice: "40", recordPurchase: false },
        referenceValue: "tbl-001",
        products: [created],
        parties: [],
        historyCount: 0,
        photos: [],
        customFields: [],
      }),
    ).rejects.toThrow("Cette référence existe déjà.");
  });

  it("creates an article with an initial purchase movement and register number", async () => {
    const photoData = "data:image/jpeg;base64,/9j/4AAQ";
    const product = await saveProductForm({
      form: {
        ...empty,
        name: "Commode chêne",
        purchasePrice: "80",
        salePrice: "220",
        recordPurchase: true,
        purchaseQuantity: "2",
        purchaseDate: "2026-04-10",
        supplierInvoiceNumber: "FA-42",
      },
      referenceValue: "COM-010",
      products: [],
      parties: [],
      historyCount: 0,
      photos: [{ id: "photo-1", dataUrl: photoData, isNew: true }],
      customFields: [],
    });

    expect(product.initialStock).toBe(0);
    expect(product.photoIds).toEqual(["photo-1"]);
    const savedMoves = await db.movements.where("productId").equals(product.id).toArray();
    expect(savedMoves).toHaveLength(1);
    expect(savedMoves[0].reason).toBe("achat");
    expect(savedMoves[0].quantity).toBe(2);
    expect(savedMoves[0].registerNumber).toBe(1);
    expect(savedMoves[0].note).toBe("Facture fournisseur FA-42");
    expect(await db.photos.get("photo-1")).toMatchObject({ productId: product.id, dataUrl: photoData });
  });

  it("removes deleted photos on edit and toggles archive state", async () => {
    const product = await saveProductForm({
      form: { ...empty, name: "Miroir", salePrice: "95", recordPurchase: false },
      referenceValue: "MIR-001",
      products: [],
      parties: [],
      historyCount: 0,
      photos: [
        { id: "p1", dataUrl: "data:image/jpeg;base64,AAA", isNew: true },
        { id: "p2", dataUrl: "data:image/jpeg;base64,BBB", isNew: true },
      ],
      customFields: [],
    });

    const updated = await saveProductForm({
      form: { ...formFrom(product), name: "Miroir doré" },
      referenceValue: product.reference,
      existing: product,
      products: [product],
      parties: [],
      historyCount: 0,
      photos: [{ id: "p2", dataUrl: "data:image/jpeg;base64,BBB", isNew: false }],
      customFields: [],
    });

    expect(updated.name).toBe("Miroir doré");
    expect(updated.photoIds).toEqual(["p2"]);
    expect(await db.photos.get("p1")).toBeUndefined();
    expect(await db.photos.get("p2")).toBeDefined();

    await setProductArchived(product.id, true);
    expect((await db.products.get(product.id))?.archived).toBe(1);
  });

  it("refuse de publier sur le site un article à prix de vente nul", async () => {
    await expect(
      saveProductForm({
        form: { ...empty, name: "Lampe", purchasePrice: "10", salePrice: "0", webPublished: true, recordPurchase: false },
        referenceValue: "LMP-001",
        products: [],
        parties: [],
        historyCount: 0,
        photos: [],
        customFields: [],
      }),
    ).rejects.toThrow("prix de vente");

    const ok = await saveProductForm({
      form: { ...empty, name: "Lampe", purchasePrice: "10", salePrice: "45", webPublished: true, recordPurchase: false },
      referenceValue: "LMP-001",
      products: [],
      parties: [],
      historyCount: 0,
      photos: [],
      customFields: [],
    });
    expect(ok.webPublished).toBe(true);
  });

  it("saveProductFormLan préserve les photos inchangées et le dépôt-vente sans empoisonner le cache photo", async () => {
    const dataUrl = "data:image/jpeg;base64,/9j/4AAQ";
    const created = await saveProductForm({
      form: { ...empty, name: "Fauteuil", salePrice: "150", recordPurchase: false },
      referenceValue: "FAU-001",
      products: [],
      parties: [],
      historyCount: 0,
      photos: [{ id: "ph-keep", dataUrl, isNew: true }],
      customFields: [],
    });
    await db.products.update(created.id, {
      consignment: { partyId: "dep-1", depositId: "d-1", commissionPercent: 30 },
    });

    const updated = await saveProductFormLan({
      form: { ...formFrom(created), name: "Fauteuil restauré", salePrice: "180" },
      referenceValue: "FAU-001",
      existingId: created.id,
      photos: [
        { id: "ph-keep", isNew: false, dataUrl: "/api/lan/photos/ph-keep" },
        { id: "ph-new", isNew: true, dataUrl: "data:image/jpeg;base64,/9j/BBBB" },
      ],
    });
    expect(updated.name).toBe("Fauteuil restauré");
    expect(updated.consignment?.depositId).toBe("d-1");
    expect(updated.photoIds).toHaveLength(2);
    expect(updated.photoIds?.[0]).toBe("ph-keep");
    const mintedPhotoId = updated.photoIds?.[1] ?? "";
    expect(mintedPhotoId).toBeTruthy();
    expect(mintedPhotoId).not.toBe("ph-new");
    expect(await loadPhoto("ph-keep")).toBe(dataUrl);
    expect(await loadPhoto(mintedPhotoId)).toBe("data:image/jpeg;base64,/9j/BBBB");
  });
});
