// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { RegisterEntry } from "@/lib/purchaseRegister";
import { checkRegisterCsv, registerCsv } from "@/lib/registerArchive";

function entry(order: number, extra: Partial<RegisterEntry> = {}): RegisterEntry {
  return {
    order,
    movementId: `m${order}`,
    date: "2026-03-05T10:00:00.000Z",
    reference: `ART-00${order}`,
    description: "Commode; noyer",
    quantity: 1,
    unitPrice: 120,
    total: 120,
    payment: "Espèces",
    sellerName: "M. Durand",
    sellerAddress: "3 rue des Lilas",
    sellerIdentity: "CNI n° 123",
    sellerBirth: "",
    voided: false,
    missingIdentity: false,
    ...extra,
  };
}

describe("archive du registre des achats", () => {
  it("ecrit un CSV lisible par Excel, une ligne par achat", async () => {
    const csv = await registerCsv([entry(1), entry(2, { voided: true })]);
    const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("N° d'ordre;Date");
    expect(lines[1]).toContain('1;05/03/2026;ART-001;"Commode; noyer";1;120,00;120,00;Espèces');
    expect(lines[2]).toContain(";Annulé;");
  });

  it("valide une archive intacte", async () => {
    expect(await checkRegisterCsv(await registerCsv([entry(1), entry(2), entry(3)]))).toBeNull();
  });

  it("repere une ligne modifiee ou supprimee", async () => {
    const csv = await registerCsv([entry(1), entry(2), entry(3)]);
    expect(await checkRegisterCsv(csv.replace("M. Durand", "M. Dupont"))).toBe(1);
    const lines = csv.split("\r\n");
    lines.splice(2, 1);
    expect(await checkRegisterCsv(lines.join("\r\n"))).toBe(2);
  });

  it("neutralise une formule Excel saisie dans un champ", async () => {
    const csv = await registerCsv([entry(1, { sellerName: "=HYPERLINK(1)" })]);
    expect(csv).toContain("'=HYPERLINK(1)");
  });
});
