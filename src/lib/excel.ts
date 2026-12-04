import { PAYMENT_LABEL, REASON_LABEL, TYPE_LABEL } from "@/lib/categories";
import { STATUS_LABEL } from "@/lib/status";
import { formatDate } from "@/lib/format";
import { paidTtcCents } from "@/lib/consignment";
import { paymentsText } from "@/lib/payments";
import { deliveryOf, saleDueCents } from "@/lib/settlement";
import { rayonList, rayonOf } from "@/lib/rayons";
import { vatChoiceLabel } from "@/lib/vat";
import type {
  InventoryCount,
  InventorySession,
  InventoryStats,
  Movement,
  Party,
  ProductRow,
  Reservation,
  RestorationCost,
  Sale,
  Settings,
} from "@/lib/types";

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

/** Payment column: the method as before, or the detail of a sale paid with several methods. */
function salePaymentCell(sale: Sale | undefined): string {
  if (!sale) return "";
  return sale.payments?.length ? paymentsText(sale.payments, " + ") : paymentCell(sale.paymentMethod);
}

/** A payment method in words, like the statuses ("Carte bancaire"); empty when not given. */
function paymentCell(method: string | undefined): string {
  return method ? (PAYMENT_LABEL[method] ?? method) : "";
}

export function buildWorkbookXml(
  rows: ProductRow[],
  movements: Movement[],
  stats: InventoryStats,
  settings: Settings | undefined,
  extra: {
    parties?: Party[];
    sales?: Sale[];
    reservations?: Reservation[];
    restorationCosts?: RestorationCost[];
    inventorySessions?: InventorySession[];
    inventoryCounts?: InventoryCount[];
  } = {},
): string {
  const customFields = settings?.customFields ?? [];
  const byId = new Map(rows.map((item) => [item.id, item]));
  // The rayon column only exists for a shop with several rayons, so other exports stay the same.
  const withRayons = rayonList(settings).length > 1;

  const articles = [
    row([
      cell("Référence"),
      cell("Description / Nom"),
      cell("Catégorie"),
      cell("Statut"),
      cell("Stock initial"),
      cell("Entrées"),
      cell("Sorties"),
      cell("Stock disponible"),
      cell("Seuil d'alerte"),
      cell("Prix d'achat"),
      cell("Prix de vente"),
      cell("Valeur du stock (achat)"),
      cell("Valeur du stock (vente)"),
      cell("Alerte"),
      cell("Réservé"),
      cell("Disponible"),
      cell("Coûts restauration"),
      cell("Dimensions"),
      cell("Matière"),
      cell("Époque"),
      cell("Style"),
      cell("État"),
      cell("Emplacement"),
      cell("Provenance"),
      cell("Facture fournisseur"),
      ...customFields.map((field) => cell(field.label)),
      cell("TVA"),
      ...(withRayons ? [cell("Rayon")] : []),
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
        cell(Math.max(item.saleValue, 0), "Number"),
        cell(item.isAlert ? "Oui" : "Non"),
        cell(item.reservedQuantity ?? 0, "Number"),
        cell(item.sellable ?? item.available, "Number"),
        cell(item.restorationCost ?? 0, "Number"),
        cell([
          item.widthCm && `L ${item.widthCm}`,
          item.heightCm && `H ${item.heightCm}`,
          item.depthCm && `P ${item.depthCm}`,
          item.lengthCm && `Long. ${item.lengthCm}`,
          item.diameterCm && `Ø ${item.diameterCm}`,
        ].filter(Boolean).join(" · ")),
        cell(item.material ?? ""),
        cell(item.era ?? ""),
        cell(item.style ?? ""),
        cell(item.condition ?? ""),
        cell(item.storageLocation ?? ""),
        cell(item.provenance ?? ""),
        cell(item.supplierInvoiceNumber ?? ""),
        ...customFields.map((field) => cell(item.extra?.[field.id] ?? "")),
        // Last column, so the columns people already use keep their place.
        cell(vatChoiceLabel(item)),
        ...(withRayons ? [cell(rayonOf(item.category, settings))] : []),
      ]),
    ),
  ];

  const journal = [
    row([
      cell("Date"),
      cell("Référence"),
      cell("Article"),
      cell("Type"),
      cell("Motif"),
      cell("Quantité"),
      cell("Prix unitaire"),
      cell("Montant"),
      cell("Client / Fournisseur"),
      cell("Note"),
      cell("Annulé"),
      cell("Date annulation"),
      cell("N° bon"),
      cell("Paiement"),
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
          cell(move.voidedAt ? "Oui" : "Non"),
          cell(move.voidedAt ? formatDate(move.voidedAt) : ""),
          cell(move.receiptNumber ?? ""),
          cell(salePaymentCell(extra.sales?.find((sale) => sale.id === move.saleId))),
        ]);
      }),
  ];

  const dashboard = [
    row([cell("Boutique"), cell(settings?.businessName || "Stockat")]),
    row([cell("Export"), cell(formatDate(new Date().toISOString()))]),
    row([]),
    row([cell("Indicateur"), cell("Montant")]),
    row([cell("CA du mois"), cell(stats.monthRevenue, "Number")]),
    row([cell("CA de l'année"), cell(stats.yearRevenue, "Number")]),
    row([cell("CA total"), cell(stats.totalRevenue, "Number")]),
    row([cell("Marge du mois"), cell(stats.monthMargin, "Number")]),
    row([cell("Marge de l'année"), cell(stats.yearMargin, "Number")]),
    row([cell("Valeur du stock (prix d'achat)"), cell(stats.stockValue, "Number")]),
    row([cell("Valeur du stock (prix de vente)"), cell(stats.saleValue, "Number")]),
    row([cell("Marge potentielle du stock"), cell(stats.potentialMargin, "Number")]),
    ...(stats.margins
      ? [
          row([cell("Marge de l'année TTC"), cell(stats.margins.year.ttc, "Number")]),
          row([cell("Marge de l'année HT (TVA classique)"), cell(stats.margins.year.ht, "Number")]),
          row([cell("Marge de l'année nette (TVA sur marge)"), cell(stats.margins.year.vatOnMargin, "Number")]),
          row([cell("TVA due sur la marge (année)"), cell(stats.margins.year.vatDueOnMargin, "Number")]),
        ]
      : []),
    row([cell("Articles en catalogue"), cell(stats.productCount, "Number")]),
    row([cell("Pièces en stock"), cell(stats.piecesInStock, "Number")]),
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
    row([cell("Référence"), cell("Article"), cell("Disponible"), cell("Seuil")]),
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

  const sales = [
    row([cell("N° bon"), cell("Date"), cell("Client"), cell("Paiement"), cell("Référence paiement"), cell("Livraison"), cell("Frais livraison"), cell("Montant articles"), cell("Acompte déjà versé"), cell("Reste à encaisser"), cell("Annulé")]),
    ...(extra.sales ?? []).map((sale) => {
      // Amounts TTC, as the customer pays them, even when prices are typed HT.
      const lines = movements.filter((move) => move.saleId === sale.id && !move.voidedAt);
      const amount = lines.reduce((sum, move) => sum + paidTtcCents(move), 0) / 100;
      const deliveryTtc = deliveryOf({ ...sale, status: "active" }, lines[0]).ttc;
      const deposit = (sale.depositCents ?? 0) / 100;
      const balance = sale.status === "voided" ? 0 : saleDueCents(sale, lines) / 100;
      return row([
        cell(sale.receiptNumber), cell(formatDate(sale.date)), cell(sale.customerName),
        cell(salePaymentCell(sale)), cell(sale.paymentReference), cell(sale.deliveryStatus),
        cell(deliveryTtc, "Number"), cell(amount, "Number"),
        cell(deposit, "Number"), cell(balance, "Number"),
        cell(sale.status === "voided" ? "Oui" : "Non"),
      ]);
    }),
  ];

  const reservations = [
    row([cell("Article"), cell("Client"), cell("Quantité"), cell("Créée le"), cell("Échéance"), cell("Acompte"), cell("Paiement"), cell("État")]),
    ...(extra.reservations ?? []).map((reservation) => row([
      cell(byId.get(reservation.productId)?.reference ?? reservation.productId),
      cell(extra.parties?.find((party) => party.id === reservation.partyId)?.name ?? reservation.partyId),
      cell(reservation.quantity, "Number"), cell(formatDate(reservation.createdAt)),
      cell(formatDate(reservation.expiresAt)), cell(reservation.depositCents / 100, "Number"),
      cell(paymentCell(reservation.depositPaymentMethod)), cell(reservation.status),
    ])),
  ];

  const restoration = [
    row([cell("Article"), cell("Date"), cell("Nature"), cell("Description"), cell("Montant"), cell("Annulé")]),
    ...(extra.restorationCosts ?? []).map((cost) => row([
      cell(byId.get(cost.productId)?.reference ?? cost.productId), cell(formatDate(cost.date)),
      cell(cost.kind), cell(cost.description), cell(cost.amountCents / 100, "Number"),
      cell(cost.voidedAt ? "Oui" : "Non"),
    ])),
  ];

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
${sheet("Articles", articles)}
${sheet("Mouvements", journal)}
${sheet("Ventes", sales)}
${sheet("Réservations", reservations)}
${sheet("Restauration", restoration)}
${sheet("Tableau de bord", dashboard)}
</Workbook>`;
}

/** Classeur d'une seule feuille (en-tetes + lignes), lisible par Excel. */
export function buildSimpleWorkbook(name: string, header: string[], lines: (string | number)[][]): string {
  const rows = [
    row(header.map((value) => cell(value))),
    ...lines.map((line) => row(line.map((value) => cell(value, typeof value === "number" ? "Number" : "String")))),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
${sheet(name, rows)}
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
