import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { Modal } from "@/components/ui";

describe("Modal", () => {
  it("ferme avec Échap et restitue le focus", async () => {
    const user = userEvent.setup();
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Ouvrir</button>
          <Modal open={open} title="Test" onClose={() => setOpen(false)}>
            <button type="button">Action</button>
          </Modal>
        </>
      );
    }
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Ouvrir" });
    await user.click(opener);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("expose un dialogue nommé", () => {
    render(
      <Modal open title="Modifier l’article" subtitle="Formulaire" onClose={() => undefined}>
        <input aria-label="Nom" />
      </Modal>,
    );
    expect(screen.getByRole("dialog", { name: "Modifier l’article" }).getAttribute("aria-modal")).toBe("true");
  });
});
