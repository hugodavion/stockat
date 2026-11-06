import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProductLabel } from "@/components/ProductLabel";
import { money } from "@/lib/format";

vi.mock("@/components/InventoryProvider", () => ({
  useInventoryContext: () => ({
    labelProductId: "p1",
    closeLabel: () => undefined,
    settings: { businessName: "Le Comptoir" },
    rows: [
      {
        id: "p1",
        name: "Commode chêne",
        reference: "COM-12",
        material: "Chêne",
        era: "1950",
        style: "Vintage",
        widthCm: 80,
        heightCm: 90,
        depthCm: 40,
        salePrice: 240,
      },
    ],
  }),
}));

describe("Étiquette article", () => {
  it("affiche le nom, le prix et la référence, sans code-barres", () => {
    const { container } = render(<ProductLabel />);
    expect(screen.getByRole("heading", { name: "Commode chêne" })).toBeTruthy();
    expect(screen.getByText("Le Comptoir")).toBeTruthy();
    expect(container.querySelector(".product-label strong")?.textContent).toBe(money(240));
    expect(container.querySelector(".label-reference")?.textContent).toBe("Réf. COM-12");
    expect(screen.getByText("Chêne · 1950 · Vintage")).toBeTruthy();
    expect(screen.getByText("L 80 cm · H 90 cm · P 40 cm")).toBeTruthy();
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector(".label-barcode")).toBeNull();
    expect(screen.queryByRole("img", { name: /code-barres/i })).toBeNull();
  });
});
