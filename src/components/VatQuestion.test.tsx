import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VatQuestion } from "@/components/VatQuestion";

const saveSettings = vi.fn(async () => undefined);
vi.mock("@/lib/db", () => ({ saveSettings: (...args: unknown[]) => saveSettings(...(args as [])) }));

describe("carte de la question TVA", () => {
  afterEach(cleanup);

  it("enregistre la franchise et se ferme", async () => {
    const onAnswered = vi.fn();
    render(<VatQuestion onAnswered={onAnswered} onLater={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Non, TVA non applicable (franchise)" }));
    await waitFor(() => expect(onAnswered).toHaveBeenCalled());
    expect(saveSettings).toHaveBeenCalledWith({ vatExempt: true, vatRate: 0, vatMarginScheme: false, vatAsked: 1 });
  });

  it("peut attendre", () => {
    const onLater = vi.fn();
    render(<VatQuestion onAnswered={() => undefined} onLater={onLater} />);
    fireEvent.click(screen.getByRole("button", { name: "Je verrai plus tard" }));
    expect(onLater).toHaveBeenCalled();
  });
});
