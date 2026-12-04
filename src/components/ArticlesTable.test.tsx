import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ArticlesTable } from "@/components/ArticlesTable";
import type { ProductRow } from "@/lib/types";

const row = (partial: Partial<ProductRow>) =>
  ({
    id: "p1",
    reference: "M245",
    name: "Buffet chêne",
    category: "Buffet",
    status: "en_stock",
    available: 1,
    sellable: 1,
    purchasePrice: 40,
    salePrice: 120,
    ...partial,
  }) as ProductRow;

const noop = () => undefined;
const handlers = { onOpen: noop, onSell: noop, onBuy: noop, onReserve: noop, onLabel: noop };

describe("articles en tableau", () => {
  afterEach(cleanup);

  it("montre une ligne par article avec ses colonnes", () => {
    render(<ArticlesTable items={[row({}), row({ id: "p2", reference: "V-001", name: "Robe", category: "Robe" })]} hidePurchase={false} rayonOf={null} {...handlers} />);
    const headers = screen.getAllByRole("columnheader").map((cell) => cell.textContent);
    expect(headers).toEqual(["Référence", "Nom", "Catégorie", "État", "Disponible", "Prix d'achat", "Prix de vente", "Actions"]);
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("M245")).toBeTruthy();
    expect(within(rows[0]).getByText("120,00 €")).toBeTruthy();
  });

  it("ajoute le rayon et cache le prix d'achat sur demande", () => {
    render(<ArticlesTable items={[row({})]} hidePurchase rayonOf={() => "Meubles"} {...handlers} />);
    const headers = screen.getAllByRole("columnheader").map((cell) => cell.textContent);
    expect(headers).toContain("Rayon");
    expect(headers).not.toContain("Prix d'achat");
    expect(screen.getByText("Meubles")).toBeTruthy();
  });
});
