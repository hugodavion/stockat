import { bumpInventory, db } from "@/lib/db";
import { bumpLanRefresh, isLanClient, lanRpc } from "@/lib/lanClient";
import { newId, nowIso, parseAmount, parseQty } from "@/lib/format";
import type { Product, ProductStatus } from "@/lib/types";
import { parseVatChoice } from "@/lib/vat";

export type ImportedArticle = {
  reference: string;
  name: string;
  category: string;
  initialStock: number;
  alertThreshold: number;
  purchasePrice: number;
  salePrice: number;
  status?: ProductStatus;
  description?: string;
  /** Own VAT read from a "TVA" column; undefined = column absent, empty or unreadable (left as is). */
  vat?: Pick<Product, "vatRate" | "vatScheme">;
  /** Columns actually present in the imported file, so omitted columns do not overwrite existing fields. */
  presentFields?: (keyof ImportedArticle)[];
};

function headerKey(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function mapHeader(header: string): keyof ImportedArticle | null {
  const key = headerKey(header);
  if (key === "reference" || key === "ref") return "reference";
  if (key === "nom" || key === "description nom" || key === "article" || key === "name") return "name";
  if (key === "details" || key === "description") return "description";
  if (key === "categorie" || key === "category") return "category";
  if (key === "stock initial" || key === "initial") return "initialStock";
  if (key === "seuil d alerte" || key === "seuil") return "alertThreshold";
  if (key === "prix d achat" || key === "achat") return "purchasePrice";
  if (key === "prix de vente" || key === "vente") return "salePrice";
  if (key === "statut" || key === "status") return "status";
  if (key === "tva" || key === "tva a la vente") return "vat";
  return null;
}

function parseCsv(text: string): string[][] {
  // Detect delimiter from the header line so commas inside French numbers or descriptions do not win.
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const sep = (firstLine.match(/;/g) || []).length >= (firstLine.match(/,/g) || []).length ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"') {
      quoted = true;
      continue;
    }
    if (ch === sep) {
      row.push(cell);
      cell = "";
      continue;
    }
    if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      continue;
    }
    if (ch !== "\r") cell += ch;
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((item) => item.some((value) => value.trim()));
}

function cellsOfRow(row: Element): string[] {
  const cells = [...row.getElementsByTagName("Cell")];
  const out: string[] = [];
  let col = 0;
  for (const cell of cells) {
    const index = Number(cell.getAttribute("ss:Index") || "");
    if (index) {
      while (col < index - 1) {
        out.push("");
        col += 1;
      }
    }
    const data = cell.getElementsByTagName("Data")[0];
    out.push(data?.textContent ?? "");
    col += 1;
  }
  return out;
}

function sheetRows(xml: Document, name: string): string[][] {
  const sheets = [...xml.getElementsByTagName("Worksheet")];
  const sheet =
    sheets.find((item) => (item.getAttribute("ss:Name") || "").toLowerCase() === name.toLowerCase()) ??
    sheets[0];
  if (!sheet) return [];
  return [...sheet.getElementsByTagName("Row")].map(cellsOfRow);
}

function rowsToArticles(table: string[][]): ImportedArticle[] {
  if (table.length < 2) return [];
  const headers = table[0].map(mapHeader);
  const presentFields = headers.filter((key): key is keyof ImportedArticle => key !== null);
  const articles: ImportedArticle[] = [];
  for (const line of table.slice(1)) {
    const raw: Record<string, string> = {};
    headers.forEach((key, index) => {
      if (key) raw[key] = line[index] ?? "";
    });
    const reference = (raw.reference ?? "").trim().replace(/\s+/g, " ").toUpperCase();
    const name = (raw.name ?? "").trim();
    if (!reference || !name) continue;
    articles.push({
      reference,
      name,
      description: "description" in raw ? raw.description.trim() : undefined,
      category: (raw.category ?? "Autre").trim() || "Autre",
      initialStock: parseQty(raw.initialStock ?? "0"),
      alertThreshold: parseQty(raw.alertThreshold ?? "0"),
      purchasePrice: parseAmount(raw.purchasePrice ?? "0"),
      salePrice: parseAmount(raw.salePrice ?? "0"),
      status: parseStatusCell(raw.status ?? ""),
      vat: raw.vat?.trim() ? parseVatChoice(raw.vat) : undefined,
      presentFields,
    });
  }
  return articles;
}

function parseStatusCell(value: string): ProductStatus | undefined {
  const key = headerKey(value).replaceAll(" ", "_");
  if (key === "en_stock" || key === "en stock") return "en_stock";
  if (key === "reserve") return "reserve";
  if (key === "restauration" || key === "en_restauration" || key === "en restauration") return "restauration";
  if (key === "vendu") return "vendu";
  return undefined;
}

export function parseArticleFile(text: string): ImportedArticle[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  let table: string[][] = [];
  if (trimmed.includes("urn:schemas-microsoft-com:office:spreadsheet") || trimmed.includes("<Workbook")) {
    const xml = new DOMParser().parseFromString(trimmed, "text/xml");
    table = sheetRows(xml, "Articles");
  } else {
    table = parseCsv(trimmed);
  }
  return rowsToArticles(table);
}

export async function importArticles(articles: ImportedArticle[]) {
  if (isLanClient()) {
    const res = await lanRpc<{ created: number; updated: number }>("importArticles", articles);
    bumpLanRefresh();
    return res;
  }
  const existing = await db.products.toArray();
  const byRef = new Map(existing.map((item) => [item.reference.trim().replace(/\s+/g, " ").toLocaleUpperCase("fr"), item]));
  const importedReferences = new Set<string>();
  let created = 0;
  let updated = 0;
  const stamp = nowIso();
  await db.transaction("rw", db.products, async () => {
    for (const item of articles) {
      const reference = item.reference.trim().replace(/\s+/g, " ").toLocaleUpperCase("fr");
      if (importedReferences.has(reference)) {
        throw new Error(`La référence ${reference} apparaît plusieurs fois dans le fichier.`);
      }
      importedReferences.add(reference);
      if (!reference || !item.name.trim()) throw new Error("Chaque ligne doit contenir une référence et un nom.");
      if (
        !Number.isFinite(item.purchasePrice) ||
        !Number.isFinite(item.salePrice) ||
        item.purchasePrice < 0 ||
        item.salePrice < 0 ||
        !Number.isSafeInteger(item.initialStock) ||
        item.initialStock < 0 ||
        !Number.isSafeInteger(item.alertThreshold) ||
        item.alertThreshold < 0
      ) {
        throw new Error(`Valeurs invalides pour l’article ${reference}.`);
      }
      const current = byRef.get(reference);
      if (current) {
        const has = (field: keyof ImportedArticle) => !item.presentFields || item.presentFields.includes(field);
        const next: Product = {
          ...current,
          name: item.name,
          description: item.description !== undefined ? item.description : current.description,
          category: has("category") ? item.category : current.category,
          alertThreshold: has("alertThreshold") ? item.alertThreshold : current.alertThreshold,
          purchasePrice: has("purchasePrice") ? item.purchasePrice : current.purchasePrice,
          salePrice: has("salePrice") ? item.salePrice : current.salePrice,
          status: item.status ?? current.status,
          updatedAt: stamp,
        };
        if (item.vat) {
          // A readable TVA cell replaces the article's own VAT ("Boutique" clears it).
          delete next.vatRate;
          delete next.vatScheme;
          Object.assign(next, item.vat);
        }
        await db.products.put(next);
        updated += 1;
      } else {
        await db.products.add({
          id: newId(),
          reference,
          referenceNormalized: reference.toLocaleLowerCase("fr"),
          name: item.name,
          description: item.description ?? "",
          category: item.category,
          purchasePrice: item.purchasePrice,
          salePrice: item.salePrice,
          initialStock: Math.max(0, item.initialStock),
          alertThreshold: Math.max(0, item.alertThreshold),
          photo: null,
          notes: "",
          status: item.status ?? "en_stock",
          ...item.vat,
          archived: 0,
          createdAt: stamp,
          updatedAt: stamp,
        });
        const createdProduct = await db.products.where("referenceNormalized").equals(reference.toLocaleLowerCase("fr")).first();
        if (createdProduct) byRef.set(reference, createdProduct);
        created += 1;
      }
    }
  });
  bumpInventory();
  return { created, updated };
}
