import { formatDate, money, qty } from "@/lib/format";
import { STATUS_LABEL } from "@/lib/status";
import { splitMoney } from "@/lib/vat";
import type { Party, ProductRow, Settings } from "@/lib/types";
import type { PendingWrite, ValueOrigin } from "@/lib/assistant/types";

function originNote(origin: ValueOrigin): string {
  switch (origin) {
    case "phrase":
      return "lu dans votre phrase";
    case "fiche":
      return "pris sur la fiche, absent de la phrase";
    case "carnet":
      return "fiche déjà dans le carnet";
    case "session":
      return "repris de l'échange en cours";
    case "devine":
      return "deviné d'après le nom";
    default:
      return "non dit, valeur par défaut";
  }
}

function pack(items: Array<string | false | undefined>): string {
  return items.filter((item): item is string => typeof item === "string").join("\n");
}

function line(label: string, value: string, origin?: ValueOrigin): string {
  return origin ? `${label} : ${value} (${originNote(origin)})` : `${label} : ${value}`;
}

function partyState(name: string, kind: "client" | "fournisseur", parties: Party[]): string {
  if (!name.trim()) {
    return kind === "client"
      ? "Personne : non précisée. La vente sera notée sans fiche (client de passage). Aucune ligne ajoutée au carnet."
      : "Fournisseur : non précisé. L'entrée sera notée sans fiche. Aucune ligne ajoutée au carnet.";
  }
  const hit = parties.find(
    (party) => party.kind === kind && party.name.trim().toLowerCase() === name.trim().toLowerCase(),
  );
  if (hit) {
    return `${kind === "client" ? "Client" : "Fournisseur"} : ${name} (déjà dans le carnet, je relie cette fiche, pas de doublon)`;
  }
  return `${kind === "client" ? "Client" : "Fournisseur"} : ${name} (absent du carnet : si vous confirmez, j'ajouterai aussi une fiche ${kind} avec ce nom, téléphone et adresse vides)`;
}

const FOOTER = `Rien de tout cela n'est encore dans le registre.
Oui = j'écris exactement cette ligne.
Non = j'annule, le registre ne bouge pas.
Pour corriger un détail, dites la quantité, le prix, ou le nom du client.`;

export function describePending(
  pending: PendingWrite,
  rows: ProductRow[],
  parties: Party[],
  settings?: Settings,
): string {
  const product = (id: string) => rows.find((row) => row.id === id);

  if (pending.kind === "sale") {
    const row = product(pending.productId);
    const total = pending.unitPrice * pending.quantity;
    const split = splitMoney(total, settings);
    const after = (row?.available ?? 0) - pending.quantity;
    const stockWarn =
      after < 0
        ? `Attention : stock actuel ${qty(row?.available ?? 0)}, cette vente le ferait passer à ${qty(after)}.`
        : after === 0
          ? `Stock actuel ${qty(row?.available ?? 0)}. Après cette vente : 0, le statut passera à Vendu.`
          : `Stock actuel ${qty(row?.available ?? 0)}. Après cette vente : ${qty(after)}.`;
    return pack([
      "Voici ce que j'ai compris, et ce que je compte écrire si vous confirmez.",
      "",
      "Action : une SORTIE dans le journal, motif vente.",
      `Article : ${row?.reference ?? "?"} · ${row?.name ?? "?"} (trouvé dans le catalogue d'après votre phrase)`,
      line("Quantité", qty(pending.quantity), pending.quantityOrigin),
      line("Prix unitaire", money(pending.unitPrice), pending.priceOrigin),
      `Total : ${money(split.ttc)} TTC · ${money(split.ht)} HT (TVA ${settings?.vatRate ?? 20} %).`,
      line("Date", formatDate(pending.date), pending.dateOrigin),
      partyState(pending.party, "client", parties),
      stockWarn,
      pending.priceOrigin === "fiche"
        ? "Vous n'avez pas dit le prix : je prends le prix de vente de la fiche. Dites le vrai montant si ce n'est pas ça."
        : false,
      "",
      FOOTER,
    ]);
  }

  if (pending.kind === "purchase") {
    const row = product(pending.productId);
    const total = pending.unitPrice * pending.quantity;
    const after = (row?.available ?? 0) + pending.quantity;
    return pack([
      "Voici ce que j'ai compris, et ce que je compte écrire si vous confirmez.",
      "",
      "Action : une ENTRÉE dans le journal, motif achat.",
      `Article : ${row?.reference ?? "?"} · ${row?.name ?? "?"} (trouvé dans le catalogue d'après votre phrase)`,
      line("Quantité", qty(pending.quantity), pending.quantityOrigin),
      line("Prix unitaire", money(pending.unitPrice), pending.priceOrigin),
      `Total : ${money(total)}.`,
      line("Date", formatDate(pending.date), pending.dateOrigin),
      partyState(pending.party, "fournisseur", parties),
      `Stock actuel ${qty(row?.available ?? 0)}. Après cette entrée : ${qty(after)}.`,
      pending.priceOrigin === "fiche"
        ? "Vous n'avez pas dit le prix : je prends le prix d'achat de la fiche."
        : false,
      "",
      FOOTER,
    ]);
  }

  if (pending.kind === "createProduct") {
    const samePrice = pending.purchasePrice === pending.salePrice && pending.purchasePrice > 0;
    const movementLine =
      pending.movement === "purchase"
        ? `Action : créer une FICHE ARTICLE, plus une ENTRÉE au journal (achat, quantité ${qty(pending.quantity)}). Le stock de départ de la fiche reste 0 : c'est l'entrée qui fait le stock.`
        : pending.movement === "sale"
          ? `Action : créer une FICHE ARTICLE, plus une SORTIE au journal (vente, quantité ${qty(pending.quantity)}). Stock de départ ${qty(pending.quantity)}, puis sortie : il restera 0.`
          : "Action : créer une FICHE ARTICLE. Pas de ligne dans le journal (ni achat, ni vente).";
    return pack([
      "Voici ce que j'ai compris, et ce que je compte écrire si vous confirmez.",
      "",
      movementLine,
      line("Nom", pending.name, "phrase"),
      pending.reference
        ? line("Référence", pending.reference, pending.referenceOrigin)
        : "Référence : à saisir sur la fiche.",
      line("Catégorie", pending.category, pending.categoryOrigin),
      line("Prix d'achat", money(pending.purchasePrice), pending.purchaseOrigin),
      line("Prix de vente", money(pending.salePrice), pending.saleOrigin),
      pending.movement
        ? false
        : line("Stock de départ sur la fiche", qty(pending.initialStock), pending.stockOrigin),
      pending.movement === "purchase" ? partyState(pending.party, "fournisseur", parties) : false,
      pending.movement === "sale" ? partyState(pending.party, "client", parties) : false,
      "Statut : En stock (valeur par défaut).",
      samePrice
        ? "Un seul montant dans la phrase : je l'ai mis à l'achat et à la vente. Corrigez si ce n'est pas ça."
        : false,
      pending.purchasePrice <= 0 && pending.salePrice <= 0
        ? "Aucun prix lu : je mettrais 0,00 €. Dites les montants avant de confirmer si ce n'est pas voulu."
        : false,
      "",
      FOOTER,
    ]);
  }

  if (pending.kind === "updatePrice") {
    const row = product(pending.productId);
    const bits: string[] = [
      "Voici ce que j'ai compris, et ce que je compte écrire si vous confirmez.",
      "",
      "Action : modifier la FICHE ARTICLE. Aucun mouvement dans le journal.",
      `Article : ${row?.reference ?? "?"} · ${row?.name ?? "?"}`,
    ];
    if (pending.salePrice != null) {
      bits.push(
        `Prix de vente : ${money(row?.salePrice ?? 0)} → ${money(pending.salePrice)} (${originNote(pending.saleOrigin ?? "phrase")})`,
      );
    }
    if (pending.purchasePrice != null) {
      bits.push(
        `Prix d'achat : ${money(row?.purchasePrice ?? 0)} → ${money(pending.purchasePrice)} (${originNote(pending.purchaseOrigin ?? "phrase")})`,
      );
    }
    bits.push("", FOOTER);
    return bits.join("\n");
  }

  if (pending.kind === "updateStatus") {
    const row = product(pending.productId);
    return [
      "Voici ce que j'ai compris, et ce que je compte écrire si vous confirmez.",
      "",
      "Action : changer le STATUT de la fiche. Stock inchangé, pas de ligne au journal.",
      `Article : ${row?.reference ?? "?"} · ${row?.name ?? "?"}`,
      `Statut actuel : ${STATUS_LABEL[row?.status ?? "en_stock"]}`,
      `Nouveau statut : ${STATUS_LABEL[pending.status]}`,
      "",
      FOOTER,
    ].join("\n");
  }

  if (pending.kind === "adjust") {
    const row = product(pending.productId);
    const current = row?.available ?? 0;
    const delta = pending.counted - current;
    return pack([
      "Voici ce que j'ai compris, et ce que je compte écrire si vous confirmez.",
      "",
      "Action : CORRIGER LE STOCK (inventaire). Une ligne d'écart dans le journal, prix 0, pas de CA.",
      `Article : ${row?.reference ?? "?"} · ${row?.name ?? "?"} (trouvé dans le catalogue d'après votre phrase)`,
      `Stock actuel dans Stockat : ${qty(current)}`,
      line("Quantité réellement comptée", qty(pending.counted), pending.countedOrigin),
      delta === 0
        ? "Aucun écart : je n'écrirais rien."
        : delta > 0
          ? `Écriture : entrée inventaire +${qty(delta)}.`
          : `Écriture : sortie inventaire ${qty(delta)}.`,
      "",
      FOOTER,
    ]);
  }

  if (pending.kind === "customerReturn") {
    const row = product(pending.productId);
    return pack([
      "Voici ce que j'ai compris, et ce que je compte écrire si vous confirmez.",
      "",
      "Action : RETOUR CLIENT. Entrée dans le journal, motif retour. Prix 0, pas de CA.",
      `Article : ${row?.reference ?? "?"} · ${row?.name ?? "?"} (trouvé dans le catalogue d'après votre phrase)`,
      line("Quantité", qty(pending.quantity), pending.quantityOrigin),
      pending.party
        ? `Client : ${pending.party}`
        : "Client : non précisé. La ligne sera notée sans fiche.",
      `Stock actuel ${qty(row?.available ?? 0)}. Après ce retour : ${qty((row?.available ?? 0) + pending.quantity)}.`,
      "",
      FOOTER,
    ]);
  }

  if (pending.kind === "loss") {
    const row = product(pending.productId);
    return pack([
      "Voici ce que j'ai compris, et ce que je compte écrire si vous confirmez.",
      "",
      "Action : PERTE / CASSE. Sortie dans le journal, motif perte. Prix 0, pas de CA.",
      `Article : ${row?.reference ?? "?"} · ${row?.name ?? "?"} (trouvé dans le catalogue d'après votre phrase)`,
      line("Quantité", qty(pending.quantity), pending.quantityOrigin),
      `Stock actuel ${qty(row?.available ?? 0)}. Après cette sortie : ${qty((row?.available ?? 0) - pending.quantity)}.`,
      "",
      FOOTER,
    ]);
  }

  const exists = parties.some(
    (party) =>
      party.kind === pending.partyKind &&
      party.name.trim().toLowerCase() === pending.name.trim().toLowerCase(),
  );
  return pack([
    "Voici ce que j'ai compris, et ce que je compte écrire si vous confirmez.",
    "",
    `Action : ${exists ? "mettre à jour" : "créer"} une fiche ${pending.partyKind === "client" ? "CLIENT" : "FOURNISSEUR"} dans le carnet.`,
    line("Nom", pending.name, "phrase"),
    line("Téléphone", pending.phone || "(vide)", pending.phone ? "phrase" : "defaut"),
    "Adresse : (vide). Email : (vide).",
    exists ? "Une fiche existe déjà sous ce nom : je la mets à jour, je n'en crée pas une deuxième." : false,
    "",
    FOOTER,
  ]);
}

export function describeApplied(pending: PendingWrite, rows: ProductRow[]): string {
  const product = (id: string) => rows.find((row) => row.id === id);
  if (pending.kind === "sale") {
    const row = product(pending.productId);
    return `C'est enregistré. Sortie vente : ${row?.reference ?? ""} ${row?.name ?? ""} · ${qty(pending.quantity)} × ${money(pending.unitPrice)}${pending.party ? ` · ${pending.party}` : " · sans client"}. Vous pouvez ouvrir le bon de vente.`;
  }
  if (pending.kind === "purchase") {
    const row = product(pending.productId);
    return `C'est enregistré. Entrée achat : ${row?.reference ?? ""} ${row?.name ?? ""} · ${qty(pending.quantity)} × ${money(pending.unitPrice)}${pending.party ? ` · ${pending.party}` : ""}.`;
  }
  if (pending.kind === "createProduct") {
    if (pending.movement === "purchase") {
      return `C'est enregistré. Fiche créée : ${pending.reference} · ${pending.name}. Entrée achat ${qty(pending.quantity)} × ${money(pending.purchasePrice)}${pending.party ? ` · ${pending.party}` : ""}.`;
    }
    if (pending.movement === "sale") {
      return `C'est enregistré. Fiche créée : ${pending.reference} · ${pending.name}. Sortie vente ${qty(pending.quantity)} × ${money(pending.salePrice)}${pending.party ? ` · ${pending.party}` : ""}.`;
    }
    return `C'est enregistré. Fiche créée : ${pending.reference} · ${pending.name}. Pas de mouvement au journal.`;
  }
  if (pending.kind === "updatePrice") {
    const row = product(pending.productId);
    return `C'est enregistré. Prix mis à jour sur ${row?.reference ?? ""} ${row?.name ?? ""}.`;
  }
  if (pending.kind === "updateStatus") {
    const row = product(pending.productId);
    return `C'est enregistré. ${row?.reference ?? ""} ${row?.name ?? ""} est maintenant ${STATUS_LABEL[pending.status]}.`;
  }
  if (pending.kind === "adjust") {
    const row = product(pending.productId);
    return `C'est enregistré. Stock de ${row?.reference ?? ""} ${row?.name ?? ""} corrigé à ${qty(pending.counted)}.`;
  }
  if (pending.kind === "customerReturn") {
    const row = product(pending.productId);
    return `C'est enregistré. Retour : ${row?.reference ?? ""} ${row?.name ?? ""} · ${qty(pending.quantity)}.`;
  }
  if (pending.kind === "loss") {
    const row = product(pending.productId);
    return `C'est enregistré. Perte : ${row?.reference ?? ""} ${row?.name ?? ""} · ${qty(pending.quantity)}.`;
  }
  return `C'est enregistré. ${pending.partyKind === "client" ? "Client" : "Fournisseur"} ${pending.name} dans le carnet.`;
}
