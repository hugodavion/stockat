/**
 * Content of the two consignment documents: the deposit slip signed when the
 * pieces are left, and the statement given to a depositor (sold, owed, paid).
 * Pure builders; the printing lives in the components.
 */
import { paidTtcCents, termsText } from "@/lib/consignment";
import type { Movement, Party, Product } from "@/lib/types";

export type DepositSlip = {
  title: string;
  depositor: Party | undefined;
  lines: { reference: string; name: string; salePrice: number; terms: string }[];
  endDate?: string;
  /** Who bears a lower price, for the kinds of terms present on the slip. */
  termsText: string;
};

/** Terms as printed on the slip: "commission 30 %" or "net 300,00 € garanti". */
function slipTerms(product: Product): string {
  return typeof product.consignment?.commissionPercent === "number" ? `commission ${termsText(product)}` : termsText(product);
}

export function depositSlip(depositId: string, products: Product[], depositor: Party | undefined): DepositSlip {
  const pieces = products.filter((item) => item.consignment?.depositId === depositId);
  const kinds = new Set(
    pieces.map((item) =>
      typeof item.consignment!.commissionPercent === "number" ? "percent" : item.consignment!.netGuaranteed ? "guaranteed" : "shared",
    ),
  );
  const rules: string[] = [];
  if (kinds.has("percent")) rules.push("La commission porte sur le prix réellement payé par l’acheteur.");
  if (kinds.has("shared")) {
    rules.push("Avec un net promis : si le meuble est vendu moins cher que ce net, le déposant reçoit le prix payé.");
  }
  if (kinds.has("guaranteed")) {
    rules.push("Avec un net garanti : le déposant reçoit ce net même si le meuble est vendu moins cher.");
  }
  return {
    title: "Bon de dépôt-vente",
    depositor,
    lines: pieces.map((item) => ({ reference: item.reference, name: item.name, salePrice: item.salePrice, terms: slipTerms(item) })),
    endDate: pieces.find((item) => item.consignment?.endDate)?.consignment?.endDate,
    termsText: rules.join(" "),
  };
}

export type DepositorStatement = {
  sold: { name: string; date: string; priceCents: number; commissionCents: number; owedCents: number; paidAt?: string }[];
  inStock: { name: string; salePrice: number }[];
  /** Owed for every sold piece, paid or not. */
  owedCents: number;
  paidCents: number;
};

/** What a depositor sold, is owed and was paid; pieces still in the shop. Returned pieces are left out. */
export function depositorStatement(partyId: string, products: Product[], movements: Movement[]): DepositorStatement {
  const statement: DepositorStatement = { sold: [], inStock: [], owedCents: 0, paidCents: 0 };
  for (const product of products) {
    const terms = product.consignment;
    if (!terms || terms.partyId !== partyId || terms.returnedAt) continue;
    const sale = movements.find(
      (move) => move.productId === product.id && move.type === "sortie" && move.reason === "vente" && !move.voidedAt,
    );
    if (!sale) {
      statement.inStock.push({ name: product.name, salePrice: product.salePrice });
      continue;
    }
    // What the customer paid, TTC: the commission and the depositor's share are TTC too.
    const priceCents = paidTtcCents(sale);
    const commissionCents = sale.consignmentCommissionCents ?? 0;
    const owed = priceCents - commissionCents;
    statement.sold.push({ name: product.name, date: sale.date, priceCents, commissionCents, owedCents: owed, paidAt: terms.paidAt });
    statement.owedCents += owed;
    statement.paidCents += terms.paidCents ?? 0;
  }
  return statement;
}
