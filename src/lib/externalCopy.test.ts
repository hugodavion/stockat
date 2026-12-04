import { describe, expect, it } from "vitest";
import { externalCopyDue, lastExternalCopyText, snoozeUntil } from "@/lib/externalCopy";

const now = new Date("2026-12-10T09:30:00");

describe("rappel de copie sur clé USB", () => {
  it("rappelle quand il n'y a jamais eu de copie, s'il y a des données", () => {
    expect(externalCopyDue({ lastAt: null, snoozedUntil: null }, true, now)).toBe(true);
    expect(externalCopyDue({ lastAt: null, snoozedUntil: null }, false, now)).toBe(false);
  });

  it("rappelle une fois par semaine", () => {
    expect(externalCopyDue({ lastAt: "2026-12-04T09:00:00", snoozedUntil: null }, true, now)).toBe(false);
    expect(externalCopyDue({ lastAt: "2026-12-03T09:30:00", snoozedUntil: null }, true, now)).toBe(true);
  });

  it("« Plus tard » repousse au lendemain matin", () => {
    const until = snoozeUntil(now);
    expect(until).toBe(new Date("2026-12-11T00:00:00").toISOString());
    expect(externalCopyDue({ lastAt: null, snoozedUntil: until }, true, now)).toBe(false);
    expect(externalCopyDue({ lastAt: null, snoozedUntil: until }, true, new Date("2026-12-11T08:00:00"))).toBe(true);
  });

  it("ignore une date illisible plutôt que de ne plus jamais rappeler", () => {
    expect(externalCopyDue({ lastAt: "n'importe quoi", snoozedUntil: "n'importe quoi" }, true, now)).toBe(true);
  });

  it("dit quand date la dernière copie", () => {
    expect(lastExternalCopyText(null)).toBe("Aucune copie sur clé USB pour l’instant.");
    expect(lastExternalCopyText("2026-12-04T10:00:00")).toBe("Dernière copie sur clé USB : le 04/12/2026.");
  });
});
