import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LabelsPrint } from "@/components/LabelsPrint";

const context = {
  labelProductIds: ["p1"] as string[] | null,
  closeLabel: () => undefined,
  settings: { businessName: "Le Comptoir", vatRate: 20, pricesAreTtc: 1 },
  rows: [
    {
      id: "p1",
      name: "Commode chêne",
      reference: "COM-12",
      description: "",
      material: "Chêne",
      era: "1950",
      style: "Vintage",
      widthCm: 80,
      heightCm: 90,
      depthCm: 40,
      salePrice: 240,
      available: 1,
    },
  ],
};

vi.mock("@/components/InventoryProvider", () => ({
  useInventoryContext: () => context,
}));

describe("Étiquette article", () => {
  beforeEach(() => window.localStorage.clear());

  it("affiche le nom, le prix et la référence, sans code-barres par défaut", () => {
    const { container } = render(<LabelsPrint />);
    expect(screen.getByRole("heading", { name: "Commode chêne" })).toBeTruthy();
    expect(screen.getByText("Le Comptoir")).toBeTruthy();
    expect(container.querySelector(".label-price")?.textContent?.replace(/\s/g, " ")).toBe("240 €");
    expect(container.querySelector(".label-reference")?.textContent).toBe("Réf. COM-12");
    expect(screen.getByText("Chêne · 1950 · Vintage")).toBeTruthy();
    expect(screen.getByText("L 80 cm · H 90 cm · P 40 cm")).toBeTruthy();
    expect(container.querySelector(".label-barcode")).toBeNull();
  });

  it("ajoute le code-barres seulement si on le demande", () => {
    window.localStorage.setItem("stockat.etiquettes.v2", JSON.stringify({ showBarcode: true }));
    const { container } = render(<LabelsPrint />);
    expect(container.querySelector(".label-barcode")).not.toBeNull();
  });
});
