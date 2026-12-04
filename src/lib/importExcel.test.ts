import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db, ensureSettings } from "@/lib/db";
import { buildWorkbookXml } from "@/lib/excel";
import { importArticles, parseArticleFile } from "@/lib/importExcel";
import { buildRows, buildStats } from "@/lib/stock";
import type { Product } from "@/lib/types";

beforeEach(async () => {
  await db.delete();
  await db.open();
  await ensureSettings();
});

afterAll(async () => {
  await db.delete();
});

describe("import des articles avec la TVA", () => {
  const csv = [
    "Référence;Nom;Prix de vente;TVA",
    "A-1;Chaise;110;10 %",
    "A-2;Bahut;300;marge",
    "A-3;Table;200;",
    "A-4;Lampe;50;n'importe quoi",
  ].join("\n");

  it("lit la colonne TVA quand elle existe", () => {
    const [a1, a2, a3, a4] = parseArticleFile(csv);
    expect(a1.vat).toEqual({ vatScheme: "normale", vatRate: 10 });
    expect(a2.vat).toEqual({ vatScheme: "marge" });
    expect(a3.vat).toBeUndefined();
    expect(a4.vat).toBeUndefined();
  });

  it("ignore la TVA sans colonne", () => {
    const [article] = parseArticleFile("Référence;Nom\nA-1;Chaise");
    expect(article.vat).toBeUndefined();
  });

  it("enregistre la TVA lue", async () => {
    await importArticles(parseArticleFile(csv));
    const chair = await db.products.where("referenceNormalized").equals("a-1").first();
    expect(chair).toMatchObject({ vatScheme: "normale", vatRate: 10 });
    const table = await db.products.where("referenceNormalized").equals("a-3").first();
    expect(table?.vatScheme).toBeUndefined();
  });
});

describe("lecture des fichiers d'articles", () => {
  it("lit un CSV au point-virgule avec les en-têtes en français", () => {
    const [article] = parseArticleFile(
      "Référence;Nom;Catégorie;Stock initial;Seuil d'alerte;Prix d'achat;Prix de vente;Statut\nbuf-1;Buffet;Buffet;2;1;12,50;1 200;Réservé",
    );
    expect(article).toMatchObject({
      reference: "BUF-1",
      name: "Buffet",
      category: "Buffet",
      initialStock: 2,
      alertThreshold: 1,
      purchasePrice: 12.5,
      salePrice: 1200,
      status: "reserve",
    });
  });

  it("lit un CSV à la virgule avec des champs entre guillemets", () => {
    const [article] = parseArticleFile('ref,nom,vente\nA-1,"Table, ""rustique""\nen chêne",150');
    expect(article.name).toBe('Table, "rustique"\nen chêne');
    expect(article.salePrice).toBe(150);
  });

  it("ignore les lignes sans référence ou sans nom et les colonnes inconnues", () => {
    const articles = parseArticleFile("Référence;Nom;Couleur\nA-1;Chaise;rouge\n;Sans ref;\nA-3;;\n");
    expect(articles).toHaveLength(1);
    expect(articles[0]).toMatchObject({ reference: "A-1", category: "Autre", purchasePrice: 0 });
  });

  it("renvoie une liste vide pour un fichier vide ou sans ligne", () => {
    expect(parseArticleFile("   ")).toEqual([]);
    expect(parseArticleFile("Référence;Nom")).toEqual([]);
  });

  it("relit le classeur exporté par Stockat", () => {
    const product: Product = {
      id: "p1",
      reference: "TBL-001",
      name: "Table",
      description: "",
      category: "Table",
      purchasePrice: 100,
      salePrice: 250,
      initialStock: 3,
      alertThreshold: 1,
      photo: null,
      notes: "",
      status: "restauration",
      vatScheme: "normale",
      vatRate: 10,
      archived: 0,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const rows = buildRows([product], []);
    const xml = buildWorkbookXml(rows, [], buildStats([product], rows, []), undefined);
    expect(parseArticleFile(xml)).toEqual([
      {
        reference: "TBL-001",
        name: "Table",
        description: "",
        category: "Table",
        initialStock: 3,
        alertThreshold: 1,
        purchasePrice: 100,
        salePrice: 250,
        status: "restauration",
        vat: { vatScheme: "normale", vatRate: 10 },
      },
    ]);
  });
});

describe("import des articles", () => {
  const article = { reference: "A-1", name: "Chaise", category: "Chaise", initialStock: 2, alertThreshold: 0, purchasePrice: 10, salePrice: 30 };

  it("crée puis met à jour sans toucher au stock d'ouverture", async () => {
    expect(await importArticles([article])).toEqual({ created: 1, updated: 0 });
    expect(await importArticles([{ ...article, name: "Chaise paillée", salePrice: 35, initialStock: 9 }])).toEqual({ created: 0, updated: 1 });
    const saved = await db.products.where("referenceNormalized").equals("a-1").toArray();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ name: "Chaise paillée", salePrice: 35, initialStock: 2 });
  });

  it("refuse une référence en double dans le fichier sans rien enregistrer", async () => {
    await expect(importArticles([article, { ...article, reference: "a-1" }])).rejects.toThrow("plusieurs fois");
    expect(await db.products.count()).toBe(0);
  });

  it("refuse un prix négatif sans rien enregistrer", async () => {
    await expect(importArticles([{ ...article, reference: "A-2" }, { ...article, purchasePrice: -1 }])).rejects.toThrow("Valeurs invalides");
    expect(await db.products.count()).toBe(0);
  });
});
