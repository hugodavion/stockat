export type MovementType = "entree" | "sortie";

export type MovementReason =
  | "achat"
  | "livraison"
  | "vente"
  | "retour"
  | "perte"
  | "inventaire"
  | "autre";

export type ProductStatus = "en_stock" | "reserve" | "restauration" | "vendu";

export type PartyKind = "client" | "fournisseur";
export type ThemeId = "terre" | "ocean" | "foret" | "prune" | "nuit" | "contraste";

export type Product = {
  id: string;
  reference: string;
  referenceNormalized?: string;
  name: string;
  description: string;
  category: string;
  purchasePrice: number;
  salePrice: number;
  initialStock: number;
  alertThreshold: number;
  photo: string | null;
  notes: string;
  status: ProductStatus;
  archived: 0 | 1;
  createdAt: string;
  updatedAt: string;
};

export type Movement = {
  id: string;
  productId: string;
  type: MovementType;
  reason: MovementReason;
  quantity: number;
  unitPrice: number;
  unitPriceCents?: number;
  unitCost?: number;
  unitCostCents?: number;
  vatRate?: number;
  pricesAreTtc?: 0 | 1;
  receiptNumber?: string;
  productReference?: string;
  productName?: string;
  businessName?: string;
  businessOwnerName?: string;
  businessAddress?: string;
  businessPhone?: string;
  businessSiret?: string;
  date: string;
  party: string;
  partyId?: string;
  partyAddress?: string;
  partyPhone?: string;
  partyEmail?: string;
  note: string;
  createdAt: string;
  updatedAt?: string;
  voidedAt?: string;
  reversalOfId?: string;
  migrationQuality?: "exact" | "estimated";
};

export type Party = {
  id: string;
  kind: PartyKind;
  name: string;
  nameNormalized?: string;
  phone: string;
  email: string;
  address: string;
  note: string;
  createdAt: string;
  updatedAt: string;
};

export type Settings = {
  id: "main";
  businessName: string;
  ownerName: string;
  address: string;
  phone: string;
  siret: string;
  theme: ThemeId;
  vatRate: number;
  pricesAreTtc: 0 | 1;
  exampleLoaded: 0 | 1;
  onboarded: 0 | 1;
};

export type ProductRow = Product & {
  entries: number;
  exits: number;
  available: number;
  isAlert: boolean;
  isOut: boolean;
  stockValue: number;
  potentialMargin: number;
};

export type MonthPoint = {
  key: string;
  label: string;
  revenue: number;
  cost: number;
  margin: number;
  salesCount: number;
};

export type InventoryStats = {
  productCount: number;
  alertCount: number;
  outCount: number;
  reservedCount: number;
  restorationCount: number;
  piecesInStock: number;
  stockValue: number;
  monthRevenue: number;
  yearRevenue: number;
  totalRevenue: number;
  monthMargin: number;
  yearMargin: number;
  totalMargin: number;
  monthSales: number;
  months: MonthPoint[];
};
