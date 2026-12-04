import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SplitPaymentFields, type SplitRow } from "@/components/sale/SplitPaymentFields";

const rows: SplitRow[] = [
  { key: "a", method: "especes", amount: "10", reference: "" },
  { key: "b", method: "cheque", amount: "10", reference: "" },
  { key: "c", method: "carte", amount: "", reference: "" },
];

describe("Paiement avec plusieurs moyens", () => {
  afterEach(cleanup);

  it("permet de retirer une ligne chèque au-delà de deux", () => {
    render(<SplitPaymentFields rows={rows} setRows={() => undefined} dueCents={5_000} onSingle={() => undefined} />);
    expect(screen.getByLabelText("N° du chèque")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Retirer" })).toHaveLength(3);
  });

  it("dit qu'il n'y a rien à encaisser plutôt qu'un dépassement", () => {
    render(<SplitPaymentFields rows={rows.slice(0, 2)} setRows={() => undefined} dueCents={0} onSingle={() => undefined} />);
    expect(document.body.textContent).toContain("Il n'y a rien à encaisser");
    expect(document.body.textContent).not.toContain("dépassent");
  });
});
