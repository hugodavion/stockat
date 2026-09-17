import type { PartyKind, ProductStatus } from "@/lib/types";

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
      purchasePrice: number;
      salePrice: number;
      initialStock: number;
      category: string;
      categoryOrigin: ValueOrigin;
      purchaseOrigin: ValueOrigin;
      saleOrigin: ValueOrigin;
      stockOrigin: ValueOrigin;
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

export type AssistantSession = {
  pending: PendingWrite | null;
  lastProductId: string | null;
  lastParty: string | null;
};
