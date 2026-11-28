import { describe, expect, it } from "vitest";
import {
  extractPartyName,
  extractReference,
  looksLikeAddProduct,
  looksLikeCa,
  looksLikeHelp,
  looksLikePurchase,
  looksLikeSale,
  looksLikeStock,
  stripIntent,
} from "@/lib/assistant/parse";

describe("assistant parse", () => {
  it("reconnait les demandes d'aide et les salutations", () => {
    expect(looksLikeHelp("bonjour")).toBe(true);
    expect(looksLikeHelp("comment ça marche")).toBe(true);
    expect(looksLikeHelp("aide")).toBe(true);
  });

  it("reconnait une vente dite naturellement", () => {
    expect(looksLikeSale("j'ai vendu la table 250 €")).toBe(true);
    expect(looksLikeSale("Vendu la table 250 €")).toBe(true);
    expect(looksLikeSale("vends la table 250")).toBe(true);
    expect(looksLikeSale("peux tu noter que j'ai vendu la table")).toBe(true);
  });

  it("reconnait une entrée de stock", () => {
    expect(looksLikePurchase("Acheté 2 chaises 80 €")).toBe(true);
    expect(looksLikePurchase("entrée de 3 tables")).toBe(true);
  });

  it("reconnait une lecture de stock", () => {
    expect(looksLikeStock("Stock de la commode")).toBe(true);
    expect(looksLikeStock("liste des articles")).toBe(true);
  });

  it("reconnait la création d'un meuble", () => {
    expect(looksLikeAddProduct("Ajouter une table, achat 100 vente 250")).toBe(true);
  });

  it("ne prend pas « ça » pour le chiffre d'affaires", () => {
    expect(looksLikeCa("ça va")).toBe(false);
    expect(looksLikeCa("chiffre d'affaires")).toBe(true);
  });

  it("extrait le nom d'article hors des mots d'intention", () => {
    expect(stripIntent("Vendu la table 250 €").toLowerCase()).toBe("table");
    expect(stripIntent("Ajouter une table, achat 100 vente 250").toLowerCase()).toBe("table");
    expect(stripIntent("j'ai acheté une table basse kharat à Mme BUIR").toLowerCase()).toBe("table basse kharat");
  });

  it("extrait le fournisseur d'un achat dit à l'atelier", () => {
    expect(looksLikePurchase("j'ai acheté une table basse kharat à Mme BUIR")).toBe(true);
    expect(extractPartyName("j'ai acheté une table basse kharat à Mme BUIR")).toMatch(/BUIR/i);
  });

  it("reconnait les mêmes intents en anglais", () => {
    expect(looksLikeSale("I sold the table 250")).toBe(true);
    expect(looksLikeSale("sold the farm table 250")).toBe(true);
    expect(looksLikePurchase("I bought a coffee table from Mrs BUIR")).toBe(true);
    expect(looksLikePurchase("bought 2 chairs 80")).toBe(true);
    expect(looksLikeStock("how many chairs left?")).toBe(true);
    expect(looksLikeAddProduct("add a table, purchase 100 sale 250")).toBe(true);
    expect(looksLikeCa("revenue")).toBe(true);
    expect(looksLikeHelp("how does it work")).toBe(true);
    expect(stripIntent("I sold the table 250").toLowerCase()).toBe("table");
    expect(extractPartyName("I bought a coffee table from Mrs BUIR")).toMatch(/BUIR/i);
  });

  it("ne prend pas les prix étiquetés pour une vente", () => {
    const phrase = "j'ai acheté une table verif complete à Mme VERIFDEPLOY achat 80 vente 220";
    expect(looksLikeSale(phrase)).toBe(false);
    expect(looksLikePurchase(phrase)).toBe(true);
    expect(extractPartyName(phrase)).toMatch(/^Mme VERIFDEPLOY$/i);
    expect(extractPartyName(phrase)).not.toMatch(/achat/i);
  });

  it("retire left d'une question de stock anglaise", () => {
    expect(stripIntent("how many chairs left?").toLowerCase()).toBe("chairs");
  });

  it("lit une référence saisie, sans en inventer", () => {
    expect(extractReference("référence KH-01")).toBe("KH-01");
    expect(extractReference("reference CT-12")).toBe("CT-12");
    expect(extractReference("TBL-012")).toBe("TBL-012");
    expect(extractReference("achat 80 vente 220")).toBeNull();
    expect(extractReference("oui")).toBeNull();
  });
});
