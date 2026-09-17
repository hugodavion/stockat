import { describe, expect, it } from "vitest";
import { formatReceiptNumber, nextReceiptNumber } from "@/lib/receipts";

describe("numéros de bon", () => {
  it("forme un numéro INV à six chiffres", () => {
    expect(formatReceiptNumber(2026, 1)).toBe("INV-2026-000001");
  });

  it("poursuit la séquence après un ancien numéro LC", () => {
    expect(
      nextReceiptNumber(
        [{ receiptNumber: "LC-2026-000003" }, { receiptNumber: "INV-2026-000002" }],
        "2026-09-17T12:00:00.000Z",
      ),
    ).toBe("INV-2026-000004");
  });
});
