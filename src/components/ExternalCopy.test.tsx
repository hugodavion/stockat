import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExternalCopyDialog } from "@/components/ExternalCopy";

vi.mock("@/lib/backup", () => ({
  exportBackup: async () => ({ version: 6, products: [], movements: [] }),
  syncDesktopPhotos: async () => undefined,
}));

const key = { letter: "E", label: "KINGSTON", type: 2, free: 1e9, fresh: true };
let found: (typeof key)[] = [];
const copy = vi.fn(async () => ({ at: "2026-12-04T10:00:00.000Z", dir: "E:\Stockat-sauvegarde" }));

/** Lets the pending promises and timers of the dialog run. */
async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("copie guidée sur clé USB", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    found = [];
    copy.mockClear();
    Object.assign(window, {
      stockat: {
        beginExternalCopy: async () => undefined,
        scanExternalDrives: async () => found,
        copyToExternalDrive: copy,
      },
    });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    delete (window as { stockat?: unknown }).stockat;
  });

  it("copie seule sur la clé branchée, après un court compte à rebours", async () => {
    const onDone = vi.fn();
    render(<ExternalCopyDialog close={() => undefined} onDone={onDone} />);
    await wait(10);
    expect(screen.getByText(/Branchez maintenant/)).toBeTruthy();
    found = [key];
    await wait(1600);
    expect(screen.getByText(/Clé trouvée : KINGSTON \(E:\)\. La copie commence dans 3 s/)).toBeTruthy();
    expect(copy).not.toHaveBeenCalled();
    // One second per act: React applies each tick before the next timer is set.
    for (let second = 0; second < 3; second += 1) await wait(1050);
    expect(copy).toHaveBeenCalledWith("E", expect.stringContaining('"version":6'));
    expect(screen.getByText(/C’est fait ! Vos données sont copiées sur KINGSTON \(E:\)/)).toBeTruthy();
    expect(onDone).toHaveBeenCalledWith("2026-12-04T10:00:00.000Z");
  });

  it("« Pas sur ce lecteur » annule la copie automatique et laisse le bouton", async () => {
    found = [key];
    render(<ExternalCopyDialog close={() => undefined} />);
    await wait(10);
    fireEvent.click(screen.getByRole("button", { name: "Pas sur ce lecteur" }));
    await wait(5000);
    expect(copy).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Copier sur KINGSTON (E:)" })).toBeTruthy();
  });

  it("quitter le rappel hebdomadaire sans copie le repousse à demain", async () => {
    const onLater = vi.fn();
    const close = vi.fn();
    render(<ExternalCopyDialog intro close={close} onLater={onLater} />);
    fireEvent.click(screen.getByRole("button", { name: "Faire la copie maintenant" }));
    await wait(10);
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    expect(onLater).toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
  });

  it("montre l'erreur de la copie et permet de réessayer", async () => {
    copy.mockRejectedValueOnce(new Error("La clé est pleine."));
    found = [{ ...key, fresh: false }];
    render(<ExternalCopyDialog close={() => undefined} />);
    await wait(10);
    fireEvent.click(screen.getByRole("button", { name: "Copier sur KINGSTON (E:)" }));
    await wait(10);
    expect(screen.getByRole("alert").textContent).toBe("La clé est pleine.");
    expect(screen.getByRole("button", { name: "Réessayer" })).toBeTruthy();
  });
});
