import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SaleForm } from "@/components/SaleForm";

// Shop with prices typed HT: the amount due must be the one saveSale records.
vi.mock("@/components/InventoryProvider", () => ({
  useInventoryContext: () => ({
    saleOpen: true,
    saleInitialProductId: "p1",
    closeSale: () => undefined,
    openReceipt: () => undefined,
    settings: { vatRate: 20, pricesAreTtc: 0 },
    rows: [{ id: "p1", reference: "TBL-001", name: "Table", salePrice: 1, available: 1, sellable: 1 }],
    parties: [],
    reservations: [],
  }),
}));

describe("Montant à encaisser", () => {
  it("arrondit le prix au centime comme la vente enregistrée", () => {
    render(<SaleForm />);
    // saveSale stores 0,13 € HT, so 0,156 € TTC, rounded to 0,16 €.
    fireEvent.change(screen.getByLabelText("Prix Table"), { target: { value: "0.125" } });
    expect(document.body.textContent).toContain("0,16");
    expect(document.body.textContent).not.toContain("0,15");
  });
});
