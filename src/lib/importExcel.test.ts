import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db, ensureSettings } from "@/lib/db";
import { importArticles, parseArticleFile } from "@/lib/importExcel";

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
