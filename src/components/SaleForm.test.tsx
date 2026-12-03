import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SaleForm } from "@/components/SaleForm";

vi.mock("@/components/InventoryProvider", () => ({
  useInventoryContext: () => ({
    saleOpen: true,
    saleInitialProductId: "p1",
    saleReservationId: "r1",
    closeSale: () => undefined,
    openReceipt: () => undefined,
    rows: [
      {
        id: "p1",
        reference: "TBL-001",
        name: "Table",
        salePrice: 250,
        available: 1,
        sellable: 0,
      },
    ],
    parties: [
      { id: "c1", kind: "client", name: "Mme Martin" },
      { id: "f1", kind: "fournisseur", name: "Dépôt" },
    ],
    reservations: [
      {
        id: "r1",
        productId: "p1",
        partyId: "c1",
        quantity: 1,
        expiresAt: "2026-12-01T00:00:00.000Z",
        status: "active",
        depositCents: 5_000,
      },
    ],
  }),
}));

function fieldValue(element: HTMLElement) {
  if (!(element instanceof HTMLSelectElement || element instanceof HTMLInputElement)) {
    throw new Error("Champ inattendu");
  }
  return element.value;
}

describe("Vente depuis une réservation", () => {
  it("reprend le client, la quantité réservée et la réservation à convertir", () => {
    render(<SaleForm />);
    // Client field is now free text with suggestions: it shows the reserved client's name.
    expect(fieldValue(screen.getByPlaceholderText("Client de passage"))).toBe("Mme Martin");
    expect(fieldValue(screen.getByRole("combobox", { name: "Réservation à convertir" }))).toBe("r1");
    expect(fieldValue(screen.getByLabelText("Quantité Table"))).toBe("1");
    expect(fieldValue(screen.getByLabelText("Prix Table"))).toBe("250");
    expect(document.body.textContent).toContain("Acompte déjà versé");
    expect(document.body.textContent).toContain("Reste à encaisser");
    expect(document.body.textContent).toContain("50,00");
    expect(document.body.textContent).toContain("200,00");
  });
});
