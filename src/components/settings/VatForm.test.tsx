import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VatForm } from "@/components/settings/VatForm";
import type { Settings } from "@/lib/types";

const save = vi.fn(async () => undefined);
vi.mock("@/components/settings/useSettingsSaver", () => ({
  useSettingsSaver: () => ({ save, busy: false, error: "", setError: () => undefined }),
}));

describe("réglages TVA", () => {
  afterEach(() => {
    cleanup();
    save.mockClear();
  });

  it("choisir son régime dans les réglages répond aussi à la question TVA", () => {
    render(<VatForm settings={{ vatRate: 20 } as Settings} onSaved={() => undefined} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /Je ne facture pas la TVA/ }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ vatExempt: true, vatAsked: 1 }), expect.any(String));
    fireEvent.click(screen.getByRole("checkbox", { name: /marge/i }));
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ vatMarginScheme: true, vatAsked: 1 }), expect.any(String));
  });
});
