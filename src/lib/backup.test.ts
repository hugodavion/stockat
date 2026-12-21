import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { exportBackup, importBackup, resetAll } from "@/lib/backup";
import { closeDays } from "@/lib/closures";
import { db, ensureSettings, saveSettings } from "@/lib/db";
import { saveSale, voidSale } from "@/lib/sales";
import type { Product } from "@/lib/types";

const product: Product = {
  id: "p1",
  reference: "TBL-001",
  referenceNormalized: "tbl-001",
  name: "Table",
  description: "",
  category: "Table",
  purchasePrice: 100,
  salePrice: 250,
  initialStock: 1,
  alertThreshold: 1,
  photo: null,
  notes: "",
  status: "en_stock",
  archived: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

beforeEach(async () => {
  await db.delete();
  await db.open();
  await ensureSettings();
  await db.products.add(product);
});

afterAll(async () => {
  await db.delete();
});

describe("sauvegardes", () => {
  it("exporte un instantané transactionnel v6 restaurable", async () => {
    const backup = await exportBackup();
    expect(backup.version).toBe(6);
    await db.products.clear();
    await importBackup(backup);
    expect(await db.products.get(product.id)).toMatchObject({
      reference: "TBL-001",
      referenceNormalized: "tbl-001",
    });
  });

  it("importe encore les sauvegardes v1 à v3", async () => {
    for (const version of [1, 2, 3] as const) {
      const backup = await exportBackup();
      const legacy = {
        version,
        exportedAt: backup.exportedAt,
        settings: backup.settings,
        products: backup.products,
        parties: backup.parties,
        movements: backup.movements,
      };
      await importBackup(legacy);
      expect(await db.products.get(product.id)).toMatchObject({ reference: "TBL-001" });
    }
  });

  it("refuse un mouvement orphelin sans modifier le registre", async () => {
    const invalid = {
      version: 3,
      exportedAt: new Date().toISOString(),
      settings: undefined,
      products: [],
      parties: [],
      movements: [
        {
          id: "m1",
          productId: "absent",
          type: "sortie",
          reason: "vente",
          quantity: 1,
          unitPrice: 100,
          unitPriceCents: 10_000,
          unitCostCents: 5_000,
          vatRate: 20,
          date: new Date().toISOString(),
        },
      ],
    };
    await expect(importBackup(invalid)).rejects.toThrow("mouvement");
    expect(await db.products.count()).toBe(1);
  });

  it("refuse les références en double", async () => {
    const backup = await exportBackup();
    backup.products.push({ ...backup.products[0], id: "p2", reference: "tbl-001" });
    await expect(importBackup(backup)).rejects.toThrow("double");
    expect(await db.products.count()).toBe(1);
  });

  it("garde les photos dans un export manuel et les restaure", async () => {
    const PHOTO = "data:image/jpeg;base64,/9j/AAAA";
    const [first] = await db.products.toArray();
    await db.photos.add({ id: "ph1", productId: first.id, dataUrl: PHOTO, createdAt: first.createdAt });
    await db.products.update(first.id, { photoIds: ["ph1"] });
    const backup = await exportBackup();
    expect(backup.photos).toHaveLength(1);
    await db.photos.clear();
    await importBackup(JSON.parse(JSON.stringify(backup)));
    expect(await db.photos.get("ph1")).toMatchObject({ productId: first.id, dataUrl: PHOTO });
    expect((await db.products.get(first.id))?.photoIds).toEqual(["ph1"]);
  });

  it("n'embarque pas les photos dans la sauvegarde automatique", async () => {
    const [first] = await db.products.toArray();
    await db.photos.add({ id: "ph1", productId: first.id, dataUrl: "data:image/jpeg;base64,/9j/AAAA", createdAt: first.createdAt });
    await db.products.update(first.id, { photoIds: ["ph1"] });
    const backup = await exportBackup({ photos: false });
    expect(backup.photos).toBeUndefined();
    expect(backup.products.find((item) => item.id === first.id)?.photoIds).toEqual(["ph1"]);
  });

  it("convertit l'ancienne photo integree d'une sauvegarde 1.1.3 (v4)", async () => {
    const PHOTO = "data:image/jpeg;base64,/9j/AAAA";
    const backup = await exportBackup();
    const legacy = { ...backup, version: 4, photos: undefined, products: backup.products.map((item) => ({ ...item, photoIds: undefined, photo: PHOTO })) };
    await importBackup(JSON.parse(JSON.stringify(legacy)));
    const restored = (await db.products.toArray())[0];
    expect(restored.photo).toBeNull();
    expect(restored.photoIds).toHaveLength(1);
    expect((await db.photos.get(restored.photoIds![0]))?.dataUrl).toBe(PHOTO);
  });
});

describe("clotures dans les sauvegardes", () => {
  async function someClosures() {
    const line = { id: "vente:s1", kind: "vente" as const, date: "2026-11-01T12:00:00.000Z", day: "2026-11-01", receiptNumber: "", customer: "", label: "Vente", amountCents: 1000, payment: "especes" as const };
    const closures = await closeDays([line], [], new Date("2026-12-11T10:00:00"));
    await db.closures.bulkAdd(closures);
    return closures;
  }

  it("garde les clotures a l'export et a la restauration", async () => {
    const closures = await someClosures();
    const backup = await exportBackup();
    expect(backup.closures).toEqual(closures);
    await db.closures.clear();
    await importBackup(backup);
    expect(await db.closures.toArray()).toEqual(closures);
  });

  it("restaure une sauvegarde v5 sans clotures", async () => {
    const old = { ...(await exportBackup()), version: 5 as const, closures: undefined };
    await someClosures();
    await importBackup(old);
    expect(await db.closures.count()).toBe(0);
  });

  it("refuse une cloture invalide", async () => {
    await someClosures();
    const backup = await exportBackup();
    const broken = { ...backup, closures: [{ ...backup.closures![0], count: "x" }] };
    await expect(importBackup(broken)).rejects.toThrow("Une clôture de la sauvegarde est invalide.");
    const twice = { ...backup, closures: [backup.closures![0], backup.closures![0]] };
    await expect(importBackup(twice)).rejects.toThrow("Une clôture de la sauvegarde est invalide.");
  });

  it("vide les clotures quand on efface tout", async () => {
    await someClosures();
    await resetAll();
    expect(await db.closures.count()).toBe(0);
  });
});

describe("depot-vente dans les sauvegardes", () => {
  it("garde les depots, les retours et les deposants", async () => {
    const now = new Date().toISOString();
    await db.products.update(product.id, {
      consignment: { partyId: "d1", depositId: "dep1", commissionPercent: 30, returnedAt: now },
    });
    await db.parties.add({ id: "d1", kind: "deposant", name: "Mme Petit", phone: "", email: "", address: "", note: "", createdAt: now, updatedAt: now });
    const move = { productId: product.id, quantity: 1, unitPrice: 0, unitPriceCents: 0, unitCostCents: 0, vatRate: 20, date: now, party: "Mme Petit", note: "", createdAt: now, updatedAt: now };
    await db.movements.bulkAdd([
      { ...move, id: "m-depot", type: "entree", reason: "depot", registerNumber: 1, depositId: "dep1" },
      { ...move, id: "m-rendu", type: "sortie", reason: "restitution" },
    ]);
    const backup = await exportBackup();
    await db.movements.clear();
    await importBackup(backup);
    expect((await db.movements.get("m-depot"))?.reason).toBe("depot");
    expect((await db.movements.get("m-rendu"))?.reason).toBe("restitution");
    expect((await db.parties.get("d1"))?.kind).toBe("deposant");
    expect((await db.products.get(product.id))?.consignment?.commissionPercent).toBe(30);
  });
});

describe("achats sans taux de TVA", () => {
  it("restaure un achat enregistre depuis la fiche article (sans taux de TVA)", async () => {
    const now = new Date().toISOString();
    // Shape written by ProductForm's "record the purchase" before 1.5.0.
    await db.movements.add({
      id: "m-fiche",
      productId: product.id,
      type: "entree",
      reason: "achat",
      quantity: 1,
      unitPrice: 80,
      unitPriceCents: 8000,
      unitCost: 80,
      unitCostCents: 8000,
      registerNumber: 1,
      date: now,
      party: "",
      note: "",
      createdAt: now,
      updatedAt: now,
    });
    await importBackup(await exportBackup());
    expect((await db.movements.get("m-fiche"))?.unitPriceCents).toBe(8000);
  });
});

describe("controle des mouvements restaures", () => {
  const backupWith = async (extra: Record<string, unknown>) => {
    const backup = (await exportBackup()) as unknown as { movements: Record<string, unknown>[] };
    const now = new Date().toISOString();
    backup.movements.push({
      id: "m-test",
      productId: product.id,
      type: "sortie",
      reason: "vente",
      quantity: 1,
      unitPrice: 100,
      unitPriceCents: 10000,
      unitCostCents: 0,
      vatRate: 20,
      date: now,
      party: "",
      note: "",
      createdAt: now,
      ...extra,
    });
    return backup;
  };

  it("refuse une vente sans taux de TVA", async () => {
    await expect(importBackup(await backupWith({ vatRate: undefined }))).rejects.toThrow("données financières historiques");
  });

  it("refuse une commission de depot-vente invalide", async () => {
    await expect(importBackup(await backupWith({ consignmentCommissionCents: "x" }))).rejects.toThrow("données financières historiques");
    await importBackup(await backupWith({ consignmentCommissionCents: -500 }));
    expect((await db.movements.get("m-test"))?.consignmentCommissionCents).toBe(-500);
  });
});

describe("reglages optionnels et anciennes sauvegardes", () => {
  it("garde les journees figees et le depot-vente en restaurant une sauvegarde d'avant la 1.5", async () => {
    await db.settings.update("main", { closeDays: true, consignment: true });
    const old = { ...(await exportBackup()), version: 5 } as unknown as Record<string, unknown>;
    const settings = { ...(old.settings as Record<string, unknown>) };
    delete settings.closeDays;
    delete settings.consignment;
    delete old.closures;
    await importBackup({ ...old, settings });
    expect(await db.settings.get("main")).toMatchObject({ closeDays: true, consignment: true });
  });

  it("applique les reglages d'une sauvegarde 1.5", async () => {
    await db.settings.update("main", { closeDays: true });
    const backup = await exportBackup();
    await db.settings.update("main", { closeDays: false });
    await importBackup(backup);
    expect((await db.settings.get("main"))?.closeDays).toBe(true);
    await db.settings.update("main", { closeDays: undefined });
    const off = await exportBackup();
    await db.settings.update("main", { closeDays: true });
    await importBackup(off);
    expect((await db.settings.get("main"))?.closeDays).toBeFalsy();
  });
});

describe("TVA par article dans les sauvegardes", () => {
  it("garde le taux et le régime des articles, des lignes et de la livraison", async () => {
    await db.products.update(product.id, { vatRate: 10, vatScheme: "normale" });
    const saleId = await saveSale({
      lines: [{ productId: product.id, quantity: 1, unitPrice: 110 }],
      date: new Date().toISOString(),
      paymentMethod: "carte",
      deliveryStatus: "a_planifier",
      deliveryFee: 12,
    });
    const backup = JSON.parse(JSON.stringify(await exportBackup()));
    await importBackup(backup);
    expect(await db.products.get(product.id)).toMatchObject({ vatRate: 10, vatScheme: "normale" });
    expect((await db.movements.where("saleId").equals(saleId).first())?.vatScheme).toBe("normale");
    expect((await db.sales.get(saleId))?.deliveryVatRate).toBe(20);
  });

  it("refuse un régime ou un taux invalide", async () => {
    const backup = JSON.parse(JSON.stringify(await exportBackup()));
    backup.products[0].vatScheme = "autre";
    await expect(importBackup(backup)).rejects.toThrow("article");
    backup.products[0].vatScheme = "normale";
    backup.products[0].vatRate = -1;
    await expect(importBackup(backup)).rejects.toThrow("article");
  });

  it("refuse un régime invalide sur une ligne ou un taux de livraison invalide", async () => {
    await saveSale({
      lines: [{ productId: product.id, quantity: 1, unitPrice: 110 }],
      date: new Date().toISOString(),
      paymentMethod: "carte",
      deliveryStatus: "non_requise",
    });
    const backup = JSON.parse(JSON.stringify(await exportBackup()));
    backup.movements[0].vatScheme = "x";
    await expect(importBackup(backup)).rejects.toThrow("mouvement");
    backup.movements[0].vatScheme = "marge";
    backup.movements[0].purchaseVatRecoverable = "oui";
    await expect(importBackup(backup)).rejects.toThrow("mouvement");
    backup.movements[0].purchaseVatRecoverable = true;
    await importBackup(JSON.parse(JSON.stringify(backup)));
    backup.sales[0].deliveryVatRate = "20";
    await expect(importBackup(backup)).rejects.toThrow("vente");
  });
});

describe("paiement avec plusieurs moyens dans les sauvegardes", () => {
  it("restaure les parts d'une vente et refuse une liste invalide", async () => {
    const saleId = await saveSale({
      lines: [{ productId: product.id, quantity: 1, unitPrice: 250 }],
      date: new Date().toISOString(),
      paymentMethod: "non_renseigne",
      payments: [{ method: "especes", amountCents: 10_000 }, { method: "carte" }],
      deliveryStatus: "non_requise",
    });
    const backup = JSON.parse(JSON.stringify(await exportBackup()));
    await importBackup(backup);
    expect((await db.sales.get(saleId))?.payments).toEqual([
      { method: "especes", amountCents: 10_000 },
      { method: "carte", amountCents: 15_000 },
    ]);
    backup.sales[0].payments = [backup.sales[0].payments[0]];
    await expect(importBackup(backup)).rejects.toThrow("vente");
  });

  it("refuse des parts dont la somme n'est pas le montant encaissé", async () => {
    await saveSale({
      lines: [{ productId: product.id, quantity: 1, unitPrice: 250 }],
      date: new Date().toISOString(),
      paymentMethod: "non_renseigne",
      payments: [{ method: "especes", amountCents: 10_000 }, { method: "carte" }],
      deliveryStatus: "a_planifier",
      deliveryFee: 12,
    });
    const backup = JSON.parse(JSON.stringify(await exportBackup()));
    backup.sales[0].payments[1].amountCents = 15_000; // 26 200 due: 1 200 missing
    await expect(importBackup(backup)).rejects.toThrow("vente");
  });

  it("restaure une vente partagée annulée", async () => {
    const saleId = await saveSale({
      lines: [{ productId: product.id, quantity: 1, unitPrice: 250 }],
      date: new Date().toISOString(),
      paymentMethod: "non_renseigne",
      payments: [{ method: "especes", amountCents: 10_000 }, { method: "carte" }],
      deliveryStatus: "a_planifier",
      deliveryFee: 12,
    });
    await voidSale(saleId);
    const backup = JSON.parse(JSON.stringify(await exportBackup()));
    await importBackup(backup);
    expect((await db.sales.get(saleId))?.payments?.[1].amountCents).toBe(16_200);
  });
});

describe("rayons et préférences dans les sauvegardes", () => {
  it("restaure les rayons et refuse des valeurs invalides", async () => {
    await saveSettings({ rayons: ["Meubles", "Vêtements"], categoryRayons: { Robe: "Vêtements" } });
    const backup = JSON.parse(JSON.stringify(await exportBackup()));
    await saveSettings({ rayons: [], categoryRayons: {} });
    await importBackup(backup);
    const settings = await db.settings.get("main");
    expect(settings?.rayons).toEqual(["Meubles", "Vêtements"]);
    expect(settings?.categoryRayons).toEqual({ Robe: "Vêtements" });
    await expect(importBackup({ ...backup, settings: { ...backup.settings, rayons: "x" } })).rejects.toThrow("réglages");
    await expect(importBackup({ ...backup, settings: { ...backup.settings, categoryRayons: [] } })).rejects.toThrow("réglages");
  });

  it("garde la réponse TVA et la vue de cette machine", async () => {
    const backup = JSON.parse(JSON.stringify(await exportBackup()));
    await saveSettings({ vatAsked: 1, articlesView: "tableau" });
    expect(JSON.stringify(await exportBackup())).not.toContain("articlesView");
    await importBackup(backup);
    const settings = await db.settings.get("main");
    expect(settings?.vatAsked).toBe(1);
    expect(settings?.articlesView).toBe("tableau");
  });

  it("restaure une ancienne sauvegarde sans toucher aux catégories", async () => {
    const old = { ...(await exportBackup()), version: 5 as const, closures: undefined };
    await importBackup(old);
    expect((await db.products.get(product.id))?.category).toBe(product.category);
    expect((await db.settings.get("main"))?.rayons).toBeUndefined();
  });

  it("conserve pricesAreTtc=1 sur une vente passée même si la boutique est en HT", async () => {
    await saveSettings({ pricesAreTtc: 1 });
    await saveSale({
      lines: [{ productId: product.id, quantity: 1, unitPrice: 120 }],
      date: "2026-09-17T12:00:00.000Z",
      paymentMethod: "carte",
      deliveryStatus: "non_requise",
    });
    await saveSettings({ pricesAreTtc: 0 });
    const backup = JSON.parse(JSON.stringify(await exportBackup()));
    await importBackup(backup);
    const [move] = await db.movements.toArray();
    expect(move?.pricesAreTtc).toBe(1);
  });

  it("accepte un ancien écart d'inventaire sans vatRate et une réservation close dont le client a été supprimé", async () => {
    const backup = JSON.parse(JSON.stringify(await exportBackup()));
    backup.movements.push({
      id: "inv-exit-1",
      productId: product.id,
      type: "sortie",
      reason: "inventaire",
      quantity: 1,
      unitPrice: 0,
      unitPriceCents: 0,
      unitCost: 0,
      unitCostCents: 0,
      date: "2026-09-17T12:00:00.000Z",
      party: "",
      note: "Inventaire",
      createdAt: "2026-09-17T12:00:00.000Z",
      updatedAt: "2026-09-17T12:00:00.000Z",
    });
    backup.reservations.push({
      id: "res-closed-1",
      productId: product.id,
      partyId: "deleted-client-id",
      quantity: 1,
      depositCents: 0,
      status: "cancelled",
      expiresAt: "2026-09-20T23:59:59.000Z",
      note: "",
      createdAt: "2026-09-15T12:00:00.000Z",
      updatedAt: "2026-09-16T12:00:00.000Z",
    });
    await importBackup(backup);
    expect((await db.movements.get("inv-exit-1"))?.vatRate).toBe(20);
    expect((await db.reservations.get("res-closed-1"))?.status).toBe("cancelled");
  });
});

describe("webOrders et pause de synchro dans les sauvegardes", () => {
  it("garde webPublished et webOrders à l'export et à la restauration", async () => {
    await db.products.update(product.id, { webPublished: true });
    const entry = {
      externalOrderId: "web-ord-9",
      kind: "sale" as const,
      status: "conflict" as const,
      errorMessage: "Stock insuffisant",
      payload: { externalOrderId: "web-ord-9" },
      createdAt: "2026-10-01T10:00:00.000Z",
      updatedAt: "2026-10-01T10:00:00.000Z",
    };
    await db.webOrders.add(entry);
    const backup = await exportBackup();
    expect(backup.webOrders).toEqual([entry]);
    await db.webOrders.clear();
    await importBackup(backup);
    expect((await db.products.get(product.id))?.webPublished).toBe(true);
    expect(await db.webOrders.toArray()).toEqual([entry]);
  });

  it("restaure une sauvegarde sans webOrders et vide les anciennes entrées locales", async () => {
    await db.webOrders.add({
      externalOrderId: "stale-1",
      kind: "sale",
      status: "imported",
      payload: {},
      createdAt: "2026-10-01T10:00:00.000Z",
      updatedAt: "2026-10-01T10:00:00.000Z",
    });
    const backup = await exportBackup();
    delete backup.webOrders;
    await importBackup(backup);
    expect(await db.webOrders.count()).toBe(0);
  });

  it("refuse une entrée webOrders invalide", async () => {
    const backup = await exportBackup();
    const broken = { ...backup, webOrders: [{ externalOrderId: "", kind: "sale", status: "bad" }] };
    await expect(importBackup(broken)).rejects.toThrow("commande web");
  });

  it("met la synchro web en pause après importBackup et resetAll", async () => {
    const calls: boolean[] = [];
    const previous = window.stockat;
    window.stockat = {
      ...(previous as NonNullable<typeof previous>),
      webSyncSetPausedAfterRestore: async (paused: boolean) => {
        calls.push(paused);
        return {
          enabled: true,
          baseUrl: "https://exemple.fr/api/stockat",
          hasApiKey: true,
          autoSyncMinutes: 5,
          pausedAfterRestore: paused,
          lastSyncAt: null,
          lastSyncError: null,
        };
      },
    };
    try {
      const backup = await exportBackup();
      await importBackup(backup);
      await resetAll();
      expect(calls).toEqual([true, true]);
    } finally {
      window.stockat = previous;
    }
  });
});
