import { REASON_LABEL, TYPE_LABEL } from "@/lib/categories";
import { STATUS_LABEL } from "@/lib/status";
import { formatDate } from "@/lib/format";
import type { InventoryStats, Movement, ProductRow, Settings } from "@/lib/types";

function xmlEscape(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function cell(value: string | number, type: "String" | "Number" = "String"): string {
  if (type === "Number") {
    const n = typeof value === "number" ? value : Number(value);
    return `<Cell><Data ss:Type="Number">${Number.isFinite(n) ? n : 0}</Data></Cell>`;
  }
  return `<Cell><Data ss:Type="String">${xmlEscape(String(value))}</Data></Cell>`;
}

function row(cells: string[]): string {
  return `<Row>${cells.join("")}</Row>`;
}

function sheet(name: string, rows: string[]): string {
  return `<Worksheet ss:Name="${xmlEscape(name)}"><Table>${rows.join("")}</Table></Worksheet>`;
}

export function buildWorkbookXml(
  rows: ProductRow[],
  movements: Movement[],
  stats: InventoryStats,
  settings: Settings | undefined,
): string {
  const byId = new Map(rows.map((item) => [item.id, item]));

  const articles = [
    row([
      cell("Reference"),
      cell("Description / Nom"),
      cell("Categorie"),
      cell("Statut"),
      cell("Stock initial"),
      cell("Entrees"),
      cell("Sorties"),
      cell("Stock disponible"),
      cell("Seuil d'alerte"),
      cell("Prix d'achat"),
      cell("Prix de vente"),
      cell("Valeur du stock"),
      cell("Alerte"),
    ]),
    ...rows.map((item) =>
      row([
        cell(item.reference),
        cell(item.name),
        cell(item.category),
        cell(STATUS_LABEL[item.status] ?? item.status),
        cell(item.initialStock, "Number"),
        cell(item.entries, "Number"),
        cell(item.exits, "Number"),
        cell(item.available, "Number"),
        cell(item.alertThreshold, "Number"),
        cell(item.purchasePrice, "Number"),
        cell(item.salePrice, "Number"),
        cell(Math.max(item.stockValue, 0), "Number"),
        cell(item.isAlert ? "Oui" : "Non"),
      ]),
    ),
  ];

  const journal = [
    row([
      cell("Date"),
      cell("Reference"),
      cell("Article"),
      cell("Type"),
      cell("Motif"),
      cell("Quantite"),
      cell("Prix unitaire"),
      cell("Montant"),
      cell("Client / Fournisseur"),
      cell("Note"),
    ]),
    ...[...movements]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((move) => {
        const product = byId.get(move.productId);
        return row([
          cell(formatDate(move.date)),
          cell(product?.reference ?? ""),
          cell(product?.name ?? ""),
          cell(TYPE_LABEL[move.type]),
          cell(REASON_LABEL[move.reason] ?? move.reason),
          cell(move.quantity, "Number"),
          cell(move.unitPrice, "Number"),
          cell(move.quantity * move.unitPrice, "Number"),
          cell(move.party),
          cell(move.note),
        ]);
      }),
  ];

  const dashboard = [
    row([cell("Boutique"), cell(settings?.businessName || "Stockat")]),
    row([cell("Export"), cell(formatDate(new Date().toISOString()))]),
    row([]),
    row([cell("Indicateur"), cell("Montant")]),
    row([cell("CA du mois"), cell(stats.monthRevenue, "Number")]),
    row([cell("CA de l'annee"), cell(stats.yearRevenue, "Number")]),
    row([cell("CA total"), cell(stats.totalRevenue, "Number")]),
    row([cell("Marge du mois"), cell(stats.monthMargin, "Number")]),
    row([cell("Marge de l'annee"), cell(stats.yearMargin, "Number")]),
    row([cell("Valeur du stock (prix d'achat)"), cell(stats.stockValue, "Number")]),
    row([cell("Articles en catalogue"), cell(stats.productCount, "Number")]),
    row([cell("Pieces en stock"), cell(stats.piecesInStock, "Number")]),
    row([cell("Articles sous le seuil"), cell(stats.alertCount, "Number")]),
    row([]),
    row([cell("Mois"), cell("CA"), cell("Marge"), cell("Ventes")]),
    ...stats.months.map((item) =>
      row([
        cell(item.label),
        cell(item.revenue, "Number"),
        cell(item.margin, "Number"),
        cell(item.salesCount, "Number"),
      ]),
    ),
    row([]),
    row([cell("Alertes stock")]),
    row([cell("Reference"), cell("Article"), cell("Disponible"), cell("Seuil")]),
    ...rows
      .filter((item) => item.isAlert)
      .map((item) =>
        row([
          cell(item.reference),
          cell(item.name),
          cell(item.available, "Number"),
          cell(item.alertThreshold, "Number"),
        ]),
      ),
  ];

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
${sheet("Articles", articles)}
${sheet("Mouvements", journal)}
${sheet("Tableau de bord", dashboard)}
</Workbook>`;
}

export function downloadExcel(xml: string, filename: string) {
  const blob = new Blob([xml], { type: "application/vnd.ms-excel" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadText(content: string, filename: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function saveTextFile(content: string, filename: string, type: string) {
  if (typeof window !== "undefined" && window.stockat?.saveFile) {
    await window.stockat.saveFile(filename, content);
    return;
  }
  downloadText(content, filename, type);
}

export async function saveExcelFile(xml: string, filename: string) {
  await saveTextFile(xml, filename, "application/vnd.ms-excel");
}
