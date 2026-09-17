import { describe, expect, it } from "vitest";
import { parseAssistantAction } from "@/lib/assistant/intent";

describe("assistant json", () => {
  it("lit une action de vente", () => {
    const action = parseAssistantAction(
      'Voici {"intent":"sale","product":"table","quantity":1,"unitPrice":250,"purchasePrice":null,"salePrice":null,"counted":null,"party":"","phone":"","partyKind":"","status":"","name":"","reply":"Je propose une vente."}',
    );
    expect(action?.intent).toBe("sale");
    expect(action?.product).toBe("table");
    expect(action?.unitPrice).toBe(250);
  });

  it("refuse un JSON sans intent connu", () => {
    expect(parseAssistantAction('{"intent":"dance","reply":"ok"}')).toBeNull();
  });

  it("coupe dès le premier objet JSON complet", () => {
    const action = parseAssistantAction(
      '{"intent":"stock","product":"table","reply":"Lecture."} du texte en trop',
    );
    expect(action?.intent).toBe("stock");
    expect(action?.product).toBe("table");
  });
});
