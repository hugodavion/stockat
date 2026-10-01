import type { InventoryStats, Party, PartyKind, ProductRow, ProductStatus, Settings } from "@/lib/types";

export type ValueOrigin = "phrase" | "fiche" | "carnet" | "session" | "defaut" | "devine";

export type PendingWrite =
  | {
      kind: "sale";
      productId: string;
      quantity: number;
      unitPrice: number;
      party: string;
      date: string;
      quantityOrigin: ValueOrigin;
      priceOrigin: ValueOrigin;
      dateOrigin: ValueOrigin;
    }
  | {
      kind: "purchase";
      productId: string;
      quantity: number;
      unitPrice: number;
      party: string;
      date: string;
      quantityOrigin: ValueOrigin;
      priceOrigin: ValueOrigin;
      dateOrigin: ValueOrigin;
    }
  | {
      kind: "createProduct";
      name: string;
      reference: string;
      referenceOrigin: ValueOrigin;
      purchasePrice: number;
      salePrice: number;
      initialStock: number;
      category: string;
      categoryOrigin: ValueOrigin;
      purchaseOrigin: ValueOrigin;
      saleOrigin: ValueOrigin;
      stockOrigin: ValueOrigin;
      movement: "" | "purchase" | "sale";
      quantity: number;
      party: string;
      partyKind: PartyKind | "";
      date: string;
    }
  | {
      kind: "updatePrice";
      productId: string;
      salePrice?: number;
      purchasePrice?: number;
      saleOrigin?: ValueOrigin;
      purchaseOrigin?: ValueOrigin;
    }
  | {
      kind: "updateStatus";
      productId: string;
      status: ProductStatus;
    }
  | {
      kind: "createParty";
      partyKind: PartyKind;
      name: string;
      phone: string;
    }
  | {
      kind: "adjust";
      productId: string;
      counted: number;
      countedOrigin: ValueOrigin;
    }
  | {
      kind: "customerReturn";
      productId: string;
      quantity: number;
      party: string;
      date: string;
      quantityOrigin: ValueOrigin;
    }
  | {
      kind: "loss";
      productId: string;
      quantity: number;
      date: string;
      quantityOrigin: ValueOrigin;
    };

export type AssistantDraft = {
  name: string;
  quantity: number;
  party: string;
  partyKind: PartyKind | "";
  movement: "" | "purchase" | "sale";
  purchasePrice: number | null;
  salePrice: number | null;
  category: string;
  reference: string;
};

export type AssistantSession = {
  pending: PendingWrite | null;
  lastProductId: string | null;
  lastParty: string | null;
  lastPartyKind: PartyKind | null;
  draft: AssistantDraft | null;
};

export type AssistantSnapshot = {
  rows: ProductRow[];
  parties: Party[];
  stats: InventoryStats;
  settings?: Settings;
};
