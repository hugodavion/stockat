import { describe, expect, it } from "vitest";
import { legalIdLine, legalIdWarning } from "@/lib/legalId";

describe("SIREN et SIRET sur les documents", () => {
  it("déduit le SIREN d'un SIRET", () => {
    expect(legalIdLine("12345678900012")).toBe("SIREN 123 456 789 · SIRET 123 456 789 00012");
    expect(legalIdLine("123 456 789 00012")).toBe("SIREN 123 456 789 · SIRET 123 456 789 00012");
  });

  it("accepte les points et les tirets", () => {
    expect(legalIdLine("123.456.789")).toBe("SIREN 123 456 789");
    expect(legalIdLine("123-456-789-00012")).toBe("SIREN 123 456 789 · SIRET 123 456 789 00012");
    expect(legalIdWarning("123.456.789")).toBe("");
  });

  it("imprime un SIREN seul", () => {
    expect(legalIdLine("123456789")).toBe("SIREN 123 456 789");
  });

  it("garde tel quel un numéro d'un autre format", () => {
    expect(legalIdLine("ABC 12")).toBe("SIRET ABC 12");
    expect(legalIdLine("")).toBe("");
    expect(legalIdLine(undefined)).toBe("");
  });

  it("prévient sans bloquer quand le nombre de chiffres ne va pas", () => {
    expect(legalIdWarning("1234")).toBe("Un SIRET a 14 chiffres, un SIREN 9.");
    expect(legalIdWarning("123 456 789")).toBe("");
    expect(legalIdWarning("12345678900012")).toBe("");
    expect(legalIdWarning("")).toBe("");
  });
});
