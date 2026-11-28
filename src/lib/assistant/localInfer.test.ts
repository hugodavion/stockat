import { describe, expect, it } from "vitest";
import { inferWithLocalParse } from "@/lib/assistant/localInfer";
import { emptySession } from "@/lib/assistant/engine";
import { withSettings } from "@/lib/settings";
import type { InventoryStats, Party, ProductRow } from "@/lib/types";

const stats: InventoryStats = {
  productCount: 2,
  alertCount: 0,
  outCount: 0,
  reservedCount: 0,
  restorationCount: 0,
  piecesInStock: 3,
  stockValue: 280,
  saleValue: 0,
  potentialMargin: 0,
  monthRevenue: 0,
  yearRevenue: 0,
  totalRevenue: 0,
  monthMargin: 0,
  yearMargin: 0,
  totalMargin: 0,
  monthSales: 0,
  months: [],
};

const table: ProductRow = {
  id: "p1",
  reference: "TBL-001",
  name: "Table de ferme en chene",
  description: "",
  category: "Table",
  purchasePrice: 100,
  salePrice: 250,
  initialStock: 2,
  alertThreshold: 1,
  photo: null,
  notes: "",
  status: "en_stock",
  archived: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  entries: 0,
  exits: 0,
  available: 2,
  isAlert: false,
  isOut: false,
  inStockSince: null,
  stockValue: 200,
  saleValue: 0,
  potentialMargin: 300,
};

const chair: ProductRow = {
  ...table,
  id: "p2",
  reference: "CHS-001",
  name: "Chaise cannage",
  category: "Chaise",
  purchasePrice: 40,
  salePrice: 80,
  available: 1,
  stockValue: 80,
  saleValue: 0,
  potentialMargin: 0,
};

const snapshot = {
  rows: [table, chair],
  parties: [] as Party[],
  stats,
  settings: withSettings(),
};

function infer(text: string) {
  return inferWithLocalParse(text, emptySession(), snapshot);
}

describe("assistant local", () => {
  it("prépare une vente dite naturellement", () => {
    const action = infer("Vendu la table 250 €");
    expect(action.intent).toBe("sale");
    expect(action.product.toLowerCase()).toMatch(/table/);
    expect(action.unitPrice).toBe(250);
  });

  it("comprend vends, sans formulation figée", () => {
    const action = infer("vends la table 250");
    expect(action.intent).toBe("sale");
    expect(action.unitPrice).toBe(250);
    expect(action.product.toLowerCase()).toMatch(/table/);
  });

  it("comprend une phrase polie avec le catalogue", () => {
    const action = infer("peux tu noter que j'ai vendu la table de ferme 250 euros");
    expect(action.intent).toBe("sale");
    expect(action.unitPrice).toBe(250);
    expect(action.product.toLowerCase()).toMatch(/table de ferme/);
  });

  it("prend un meuble + un prix pour une vente", () => {
    const action = infer("la table de ferme 250");
    expect(action.intent).toBe("sale");
    expect(action.unitPrice).toBe(250);
  });

  it("prépare une entrée avec quantité", () => {
    const action = infer("Acheté 2 chaises 80 €");
    expect(action.intent).toBe("purchase");
    expect(action.quantity).toBe(2);
    expect(action.unitPrice).toBe(80);
    expect(action.product.toLowerCase()).toMatch(/chaise/);
  });

  it("lit le stock d'un meuble", () => {
    const action = infer("il reste des chaises ?");
    expect(action.intent).toBe("stock");
    expect(action.product.toLowerCase()).toMatch(/chaise/);
  });

  it("prépare un nouvel article avec les deux prix", () => {
    const action = infer("Ajouter une table, achat 100 vente 250");
    expect(action.intent).toBe("create_product");
    expect(action.purchasePrice).toBe(100);
    expect(action.salePrice).toBe(250);
  });

  it("lit le chiffre d'affaires", () => {
    expect(infer("Chiffre d'affaires").intent).toBe("ca");
  });

  it("garde le nom d'un meuble inconnu au lieu de coller un article du catalogue", () => {
    const action = infer("j'ai acheté une table basse kharat à Mme BUIR");
    expect(action.intent).toBe("purchase");
    expect(action.product.toLowerCase()).toBe("table basse kharat");
    expect(action.party).toMatch(/BUIR/i);
    expect(action.partyKind).toBe("fournisseur");
  });

  it("comprend une vente et un achat en anglais", () => {
    const sale = infer("I sold the table 250");
    expect(sale.intent).toBe("sale");
    expect(sale.unitPrice).toBe(250);
    expect(sale.product.toLowerCase()).toMatch(/table/);

    const buy = infer("I bought a coffee table kharat from Mrs BUIR");
    expect(buy.intent).toBe("purchase");
    expect(buy.product.toLowerCase()).toMatch(/coffee table kharat/);
    expect(buy.party).toMatch(/BUIR/i);
    expect(buy.partyKind).toBe("fournisseur");
  });

  it("lit le stock anglais d'une chaise du catalogue", () => {
    const action = infer("how many chairs left?");
    expect(action.intent).toBe("stock");
    expect(action.product.toLowerCase()).toMatch(/chaise/);
  });

  it("ne crée pas un meuble à partir d'une phrase hors sujet", () => {
    expect(infer("il fait beau demain").intent).toBe("help");
  });

  it("prend un achat même si les deux prix sont étiquetés", () => {
    const action = infer("j'ai acheté une table verif complete à Mme VERIFDEPLOY achat 80 vente 220");
    expect(action.intent).toBe("purchase");
    expect(action.product.toLowerCase()).toMatch(/table verif complete/);
    expect(action.party).toMatch(/^Mme VERIFDEPLOY$/i);
    expect(action.unitPrice).toBe(80);
    expect(action.salePrice).toBe(220);
  });
});
