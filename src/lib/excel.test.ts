import { describe, expect, it } from "vitest";
import { buildWorkbookXml } from "@/lib/excel";
import { buildRows, buildStats } from "@/lib/stock";
import type { Product } from "@/lib/types";

const base: Product = {
  id: "p1",
  reference: "TBL-001",
  name: "Table",
  description: "",
  category: "Table",
  purchasePrice: 100,
  salePrice: 250,
  initialStock: 1,
  alertThreshold: 0,
  photo: null,
  notes: "",
  status: "en_stock",
  archived: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("export Excel des articles", () => {
  it("ajoute la TVA de chaque article en dernière colonne", () => {
    const products = [base, { ...base, id: "p2", reference: "CHS-001", vatScheme: "normale" as const, vatRate: 5.5 }];
    const rows = buildRows(products, []);
    const xml = buildWorkbookXml(rows, [], buildStats(products, rows, []), undefined);
    const articles = xml.slice(xml.indexOf('ss:Name="Articles"'), xml.indexOf("</Worksheet>"));
    const header = articles.slice(0, articles.indexOf("</Row>"));
    expect(header.trimEnd().endsWith('<Data ss:Type="String">TVA</Data></Cell>')).toBe(true);
    expect(articles).toContain(">Boutique<");
    expect(articles).toContain(">5,5 %<");
  });
});
