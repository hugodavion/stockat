// @vitest-environment node
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { backupsToDelete } = require("./backupRetention.cjs") as {
  backupsToDelete: (files: { name: string; time: number }[], keepRecent?: number, keepDays?: number) => string[];
};

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// Noon local time, so that a few hours either side stay on the same calendar day.
const base = new Date(2026, 11, 3, 12, 0, 0).getTime();

/** One backup per minute, `count` of them, on the day `daysAgo` before the base date. */
function dayOfWork(daysAgo: number, count: number) {
  return Array.from({ length: count }, (_, i) => ({ name: `j${daysAgo}-${i}`, time: base - daysAgo * DAY + i * 60_000 }));
}

describe("conservation des sauvegardes", () => {
  it("garde tout tant qu'il y a peu de copies", () => {
    expect(backupsToDelete(dayOfWork(0, 10))).toEqual([]);
  });

  it("garde les 30 dernieres et la derniere copie de chaque jour", () => {
    const files = [...dayOfWork(0, 50), ...dayOfWork(1, 5), ...dayOfWork(2, 5)];
    const deleted = new Set(backupsToDelete(files));
    // Today: the 30 newest (j0-20 to j0-49) are kept, older ones of today go.
    expect(deleted.has("j0-49")).toBe(false);
    expect(deleted.has("j0-20")).toBe(false);
    expect(deleted.has("j0-19")).toBe(true);
    // Previous days: only their last backup is kept.
    expect(deleted.has("j1-4")).toBe(false);
    expect(deleted.has("j1-3")).toBe(true);
    expect(deleted.has("j2-4")).toBe(false);
    expect(deleted.size).toBe(20 + 4 + 4);
  });

  it("compte les jours travailles, pas les jours du calendrier", () => {
    // 20 days with one backup each, every other day (shop closed in between).
    const files = Array.from({ length: 20 }, (_, i) => ({ name: `d${i}`, time: base - i * 2 * DAY }));
    const deleted = backupsToDelete(files, 0, 14);
    expect(deleted).toEqual(["d14", "d15", "d16", "d17", "d18", "d19"]);
  });

  it("ne garde qu'une copie par jour au-dela des 14 jours", () => {
    const files = Array.from({ length: 16 }, (_, i) => dayOfWork(i, 2)).flat();
    const deleted = backupsToDelete(files, 0, 14);
    // 14 most recent days keep their last copy; days 14 and 15 lose both.
    expect(deleted).toHaveLength(14 + 4);
    expect(deleted).not.toContain("j13-1");
    expect(deleted).toContain("j14-1");
  });
});
