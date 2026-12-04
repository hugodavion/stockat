// @vitest-environment node
import { describe, expect, it } from "vitest";
import { closeDays } from "@/lib/closures";
import { checkReceiptsBookCsv, closuresCsv, receiptsBookCsv } from "@/lib/receiptsArchive";
import type { BookLine } from "@/lib/receiptsBook";

function line(id: string, amountCents: number, extra: Partial<BookLine> = {}): BookLine {
  return {
    id,
    kind: "vente",
    date: "2026-03-05T12:00:00.000Z",
    day: "2026-03-05",
    receiptNumber: "INV-2026-0001",
    customer: "Mme Martin",
    label: "Vente – Commode; noyer",
    amountCents,
    payment: "especes",
    ...extra,
  };
}

describe("archive du livre des recettes", () => {
  it("ecrit une ligne par encaissement, les annulations en negatif", async () => {
    const csv = await receiptsBookCsv([line("vente:1", 17000), line("annulation:1", -17000, { kind: "annulation" })]);
    const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe("Date;N° de bon;Client;Libellé;Montant (€);Règlement;Empreinte");
    expect(lines[1]).toContain('05/03/2026;INV-2026-0001;Mme Martin;"Vente – Commode; noyer";170,00;Espèces;');
    expect(lines[2]).toContain(";-170,00;");
  });

  it("repere une ligne modifiee", async () => {
    const csv = await receiptsBookCsv([line("vente:1", 17000), line("vente:2", 5000)]);
    expect(await checkReceiptsBookCsv(csv)).toBeNull();
    expect(await checkReceiptsBookCsv(csv.replace("170,00", "17,00"))).toBe(1);
  });

  it("liste les clotures avec leur empreinte", async () => {
    const closures = await closeDays([line("vente:1", 17000)], [], new Date("2026-12-11T10:00:00"));
    const rows = closuresCsv(closures).replace(/^﻿/, "").trim().split("\r\n");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toBe("Journée;Ventes;Total (€);Espèces;Carte;Virement;Chèque;Autre;Non renseigné;Cumul (€);Empreinte");
    expect(rows[1]).toBe(`05/03/2026;1;170,00;170,00;0,00;0,00;0,00;0,00;0,00;170,00;${closures[0].hash}`);
  });
});
