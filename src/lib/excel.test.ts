import { describe, expect, it } from "vitest";
import { buildWorkbookXml } from "@/lib/excel";
import { buildRows, buildStats } from "@/lib/stock";
import { paymentsText } from "@/lib/payments";
import { withClothingRayon } from "@/lib/rayons";
import { withSettings } from "@/lib/settings";
import type { Movement, Product, Sale, Settings } from "@/lib/types";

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

describe("classeur Excel exporté", () => {
  const products: Product[] = [
    { ...base, name: 'Table "Louis" & <fils>', extra: { f1: "Noyer" } },
    { ...base, id: "p2", reference: "CHS-001", name: "Chaise", status: "vendu", purchasePrice: 12.5, salePrice: 40 },
  ];
  const settings = { customFields: [{ id: "f1", label: "Essence" }] } as unknown as Settings;
  const rows = buildRows(products, []);
  const xml = buildWorkbookXml(rows, [], buildStats(products, rows, []), settings);

  it("contient les six feuilles", () => {
    for (const name of ["Articles", "Mouvements", "Ventes", "Réservations", "Restauration", "Tableau de bord"]) {
      expect(xml).toContain(`<Worksheet ss:Name="${name}">`);
    }
  });

  it("échappe les caractères spéciaux du XML", () => {
    expect(xml).toContain("Table &quot;Louis&quot; &amp; &lt;fils&gt;");
    expect(new DOMParser().parseFromString(xml, "text/xml").getElementsByTagName("parsererror")).toHaveLength(0);
  });

  it("écrit les prix en nombres et les statuts en toutes lettres", () => {
    expect(xml).toContain('<Data ss:Type="Number">12.5</Data>');
    expect(xml).toContain(">Vendu<");
  });

  it("ajoute une colonne par champ personnalisé", () => {
    expect(xml).toContain(">Essence<");
    expect(xml).toContain(">Noyer<");
  });
});

describe("ventes payées avec plusieurs moyens dans le classeur", () => {
  it("détaille les moyens dans la feuille Ventes", () => {
    const payments = [
      { method: "especes" as const, amountCents: 20_000 },
      { method: "carte" as const, amountCents: 30_000 },
    ];
    const rows = buildRows([base], []);
    const sale = {
      id: "s1", receiptNumber: "INV-2026-000001", date: "2026-03-05T12:00:00.000Z", customerName: "", customerAddress: "",
      customerPhone: "", customerEmail: "", paymentMethod: "carte", paymentReference: "", payments, deliveryStatus: "non_requise",
      deliveryAddress: "", deliveryFeeCents: 0, deliveryNote: "", depositCents: 0, businessName: "", businessOwnerName: "",
      businessAddress: "", businessPhone: "", businessSiret: "", note: "", status: "active",
      createdAt: "2026-03-05T12:00:00.000Z", updatedAt: "2026-03-05T12:00:00.000Z",
    } as Sale;
    const xml = buildWorkbookXml(rows, [], buildStats([base], rows, []), undefined, { sales: [sale] });
    const sheet = xml.slice(xml.indexOf('ss:Name="Ventes"'));
    expect(sheet.slice(0, sheet.indexOf("</Worksheet>"))).toContain(`>${paymentsText(payments, " + ")}<`);
  });

  it("écrit le moyen d'une vente à un seul moyen en toutes lettres, comme le détail", () => {
    const rows = buildRows([base], []);
    const sale = {
      id: "s2", receiptNumber: "INV-2026-000002", date: "2026-03-05T12:00:00.000Z", customerName: "", customerAddress: "",
      customerPhone: "", customerEmail: "", paymentMethod: "carte", paymentReference: "", deliveryStatus: "non_requise",
      deliveryAddress: "", deliveryFeeCents: 0, deliveryNote: "", depositCents: 0, businessName: "", businessOwnerName: "",
      businessAddress: "", businessPhone: "", businessSiret: "", note: "", status: "active",
      createdAt: "2026-03-05T12:00:00.000Z", updatedAt: "2026-03-05T12:00:00.000Z",
    } as Sale;
    const xml = buildWorkbookXml(rows, [], buildStats([base], rows, []), undefined, { sales: [sale] });
    const sheet = xml.slice(xml.indexOf('ss:Name="Ventes"'));
    const ventes = sheet.slice(0, sheet.indexOf("</Worksheet>"));
    expect(ventes).toContain(">Carte bancaire<");
    expect(ventes).not.toContain(">carte<");
  });
});

describe("reste à encaisser dans la feuille Ventes", () => {
  it("compte en TTC une vente saisie HT", () => {
    const rows = buildRows([base], []);
    const sale = {
      id: "s3", receiptNumber: "INV-2026-000003", date: "2026-03-05T12:00:00.000Z", customerName: "", customerAddress: "",
      customerPhone: "", customerEmail: "", paymentMethod: "carte", paymentReference: "", deliveryStatus: "a_planifier",
      deliveryAddress: "", deliveryFeeCents: 1_000, deliveryVatRate: 20, deliveryNote: "", depositCents: 2_000,
      businessName: "", businessOwnerName: "", businessAddress: "", businessPhone: "", businessSiret: "", note: "",
      status: "active", createdAt: "2026-03-05T12:00:00.000Z", updatedAt: "2026-03-05T12:00:00.000Z",
    } as Sale;
    // 100 HT at 20 % = 120 TTC, delivery 10 HT = 12 TTC, deposit 20: 112 left to pay.
    const line = {
      id: "m3", saleId: "s3", productId: base.id, type: "sortie", reason: "vente", quantity: 1, unitPrice: 100,
      unitPriceCents: 10_000, vatRate: 20, pricesAreTtc: 0, date: sale.date, party: "", note: "",
    } as Movement;
    const xml = buildWorkbookXml(rows, [line], buildStats([base], rows, [line]), undefined, { sales: [sale] });
    const sheet = xml.slice(xml.indexOf('ss:Name="Ventes"'));
    const ventes = sheet.slice(0, sheet.indexOf("</Worksheet>"));
    const numbers = [...ventes.matchAll(/ss:Type="Number">([^<]*)</g)].map((match) => Number(match[1]));
    // Frais livraison, Montant articles, Acompte, Reste à encaisser.
    expect(numbers).toEqual([12, 120, 20, 112]);
  });
});

describe("colonne Rayon", () => {
  const robe = { ...base, id: "p-robe", reference: "V-001", category: "Robe" };
  const sheetOf = (xml: string) => {
    const sheet = xml.slice(xml.indexOf('ss:Name="Articles"'));
    return sheet.slice(0, sheet.indexOf("</Worksheet>"));
  };

  it("apparaît avec deux rayons", () => {
    const settings = withSettings(withClothingRayon({}));
    const rows = buildRows([base, robe], []);
    const sheet = sheetOf(buildWorkbookXml(rows, [], buildStats([base, robe], rows, []), settings));
    expect(sheet).toContain(">Rayon<");
    expect(sheet).toContain(">Vêtements<");
  });

  it("n'apparaît pas avec un seul rayon", () => {
    const rows = buildRows([base], []);
    expect(sheetOf(buildWorkbookXml(rows, [], buildStats([base], rows, []), undefined))).not.toContain(">Rayon<");
  });
});
