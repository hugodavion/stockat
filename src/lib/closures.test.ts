// @vitest-environment node
import { describe, expect, it } from "vitest";
import { checkClosures, closableThrough, closeDays, closedThrough, closureMismatch, isDayClosed } from "@/lib/closures";
import type { BookLine } from "@/lib/receiptsBook";
import type { DayClosure } from "@/lib/types";

const local = (day: string, time = "10:00:00") => new Date(`${day}T${time}`);

function bookLine(day: string, cents: number, id = `vente:${day}-${cents}`): BookLine {
  return {
    id,
    kind: "vente",
    date: local(day, "12:00:00").toISOString(),
    day,
    receiptNumber: "",
    customer: "",
    label: "Vente",
    amountCents: cents,
    payment: "especes",
  };
}

describe("cloture des journees", () => {
  it("cloture les journees de plus de 7 jours seulement", async () => {
    const now = local("2026-12-11");
    expect(closableThrough(now)).toBe("2026-12-03");
    const closures = await closeDays([bookLine("2026-12-03", 1000), bookLine("2026-12-04", 2000)], [], now);
    expect(closures.map((item) => item.day)).toEqual(["2026-12-03"]);
    expect(closures[0]).toMatchObject({ id: "2026-12-03", count: 1, totalCents: 1000, byPayment: { especes: 1000 } });
  });

  it("chaine les clotures et cumule les totaux", async () => {
    const closures = await closeDays(
      [bookLine("2026-11-01", 1000), bookLine("2026-11-01", 500, "vente:b"), bookLine("2026-11-02", 2000)],
      [],
      local("2026-12-11"),
    );
    expect(closures).toHaveLength(2);
    expect(closures[0]).toMatchObject({ count: 2, totalCents: 1500, cumulativeCents: 1500 });
    expect(closures[1].previousHash).toBe(closures[0].hash);
    expect(closures[1].cumulativeCents).toBe(3500);
    expect(closures[0].hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("ne cloture jamais avant la derniere cloture", async () => {
    const [existing] = await closeDays([bookLine("2026-11-20", 1000)], [], local("2026-12-11"));
    const added = await closeDays([bookLine("2026-11-18", 700), bookLine("2026-11-20", 1000)], [existing], local("2026-12-11"));
    expect(added).toEqual([]);
    expect(isDayClosed("2026-11-18", [existing], local("2026-12-11"))).toBe(true);
  });

  it("reste ferme meme si l'horloge recule", async () => {
    const [existing] = await closeDays([bookLine("2026-11-20", 1000)], [], local("2026-12-11"));
    const now = local("2026-11-10");
    expect(closedThrough([existing], now)).toBe("2026-11-20");
    expect(isDayClosed("2026-11-15", [existing], now)).toBe(true);
    expect(isDayClosed("2026-11-21", [existing], now)).toBe(false);
  });

  it("repere une cloture modifiee", async () => {
    const closures = await closeDays(
      [bookLine("2026-11-01", 1000), bookLine("2026-11-02", 2000), bookLine("2026-11-03", 3000)],
      [],
      local("2026-12-11"),
    );
    expect(await checkClosures(closures)).toBeNull();
    const changed: DayClosure[] = closures.map((item, index) => (index === 0 ? { ...item, totalCents: 9 } : item));
    expect(await checkClosures(changed)).toBe("2026-11-01");
  });

  it("ne refait pas une journee deja cloturee", async () => {
    const lines = [bookLine("2026-11-01", 1000), bookLine("2026-11-02", 2000)];
    const first = await closeDays(lines, [], local("2026-12-11"));
    expect(await closeDays(lines, first, local("2026-12-11"))).toEqual([]);
  });

  it("continue la chaine apres les clotures existantes", async () => {
    const first = await closeDays([bookLine("2026-11-01", 1000)], [], local("2026-11-20"));
    const next = await closeDays([bookLine("2026-11-01", 1000), bookLine("2026-11-15", 400)], first, local("2026-12-11"));
    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({ previousHash: first[0].hash, cumulativeCents: 1400 });
    expect(await checkClosures([...first, ...next])).toBeNull();
  });

  it("repere une journee cloturee dont les lignes ont change depuis", async () => {
    const lines = [bookLine("2026-11-01", 1000), bookLine("2026-11-02", 2000)];
    const closures = await closeDays(lines, [], local("2026-12-11"));
    expect(closureMismatch(lines, closures)).toBeNull();
    // A sale typed later at a closed date while the setting was off.
    expect(closureMismatch([...lines, bookLine("2026-11-02", 500, "vente:late")], closures)).toBe("2026-11-02");
    // A closed day whose lines all disappeared.
    expect(closureMismatch([lines[1]], closures)).toBe("2026-11-01");
  });
});
