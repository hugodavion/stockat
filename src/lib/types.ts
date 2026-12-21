import type { MarginSet } from "@/lib/margin";

export type MovementType = "entree" | "sortie";

export type MovementReason =
  | "achat"
  | "livraison"
  | "vente"
  | "retour"
  | "perte"
  | "inventaire"
  | "autre"
  /** Entree of a piece left on consignment (dépôt-vente). */
  | "depot"
  /** Sortie of an unsold consigned piece handed back to its depositor. */
  | "restitution";

export type ProductStatus = "en_stock" | "reserve" | "restauration" | "vendu";

export type PartyKind = "client" | "fournisseur" | "deposant";
// "foret" (Sauge et creme) was removed in 1.4.0: a saved "foret" falls back to the default theme.
export type ThemeId = "terre" | "ocean" | "prune" | "noel" | "nuit" | "contraste" | "perso";
export type MarginMode = "ttc" | "ht" | "tva-marge";
export type TextSize = "normal" | "grand" | "tres-grand";
export type PaymentMethod = "non_renseigne" | "especes" | "carte" | "virement" | "cheque" | "autre";
export type FurnitureCondition = "non_renseigne" | "excellent" | "bon" | "usage" | "a_restaurer" | "restaure";
/**
 * How a sale line is taxed: "marge" = margin scheme (no VAT shown, VAT due on
 * the margin), "normale" = VAT on the whole price.
 */
export type VatScheme = "marge" | "normale";
export type DeliveryStatus = "non_requise" | "a_planifier" | "planifiee" | "livree" | "annulee";

/**
 * A piece left on consignment: the shop sells it for the depositor and keeps a
 * commission (a percentage, or the price minus a promised net).
 */
export type Consignment = {
  partyId: string;
  /** Shared by the pieces of one deposit (one slip). */
  depositId: string;
  commissionPercent?: number;
  netCents?: number;
  /** With a promised net: the depositor gets it even when the piece sells for less. */
  netGuaranteed?: boolean;
  /** End of the contract, local day AAAA-MM-JJ. */
  endDate?: string;
  paidAt?: string;
  paidCents?: number;
  paidMethod?: PaymentMethod;
  returnedAt?: string;
};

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
  /** Ancienne photo integree a la fiche. Depuis la 1.2.0 : table `photos` (photoIds). */
  photo: string | null;
  /** Photos de l'article (table `photos`), la premiere est la photo principale. */
  photoIds?: string[];
  /** Valeurs des champs personnalises, par identifiant de champ. */
  extra?: Record<string, string>;
  notes: string;
  widthCm?: number | null;
  heightCm?: number | null;
  depthCm?: number | null;
  lengthCm?: number | null;
  diameterCm?: number | null;
  material?: string;
  era?: string;
  style?: string;
  condition?: FurnitureCondition;
  storageLocation?: string;
  provenance?: string;
  supplierInvoiceNumber?: string;
  status: ProductStatus;
  /** Set only for a piece on consignment. */
  consignment?: Consignment;
  /** Own VAT rate at sale (with vatScheme "normale"); absent = the shop's rate. */
  vatRate?: number;
  /** Own VAT scheme at sale; absent = follows the shop setting. */
  vatScheme?: VatScheme;
  /** Published on an optionally connected website (web sync). */
  webPublished?: boolean;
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
  /**
   * Order number in the purchase register (purchases only), given once when the
   * purchase is recorded and never recomputed: like a paper register.
   */
  registerNumber?: number;
  /** Same id on every purchase bought together for one price (achat en lot). */
  lotId?: string;
  /** Deposit (dépôt-vente) this entree belongs to. */
  depositId?: string;
  /** Sale of a consigned piece: the shop's commission for the whole line, TTC (on what the customer paid), frozen at sale time. */
  consignmentCommissionCents?: number;
  /** Sale line: VAT scheme frozen at sale time. Absent on older lines, which follow the shop setting. */
  vatScheme?: VatScheme;
  /**
   * Sale line at normal VAT in a margin-scheme shop (piece bought new from a pro):
   * its purchase price was typed TTC and its VAT is recoverable, so the margin is
   * read HT. Frozen at sale time so the margin stays put if the shop changes scheme.
   */
  purchaseVatRecoverable?: boolean;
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
  saleId?: string;
  inventorySessionId?: string;
  purchaseUnitCostCents?: number;
  restorationUnitCostCents?: number;
  /** Mode de reglement d'un achat (registre des achats). Les ventes l'ont sur `Sale`. */
  paymentMethod?: PaymentMethod;
  /** Piece d'identite du vendeur, figee au moment de l'achat (registre des achats). */
  sellerId?: SellerIdentity;
  migrationQuality?: "exact" | "estimated";
};

export type SellerIdentity = {
  /** Nature de la piece : carte d'identite, passeport, permis... */
  documentType: string;
  documentNumber: string;
  documentDate: string;
  documentAuthority: string;
  /** Date et lieu de naissance. */
  birth?: string;
};

export type Photo = { id: string; productId: string; dataUrl: string; createdAt: string };

export type CustomField = { id: string; label: string; onLabel?: boolean };

/** One part of a sale paid with several methods the same day. */
export type SalePayment = {
  method: PaymentMethod;
  amountCents: number;
  /** Cheque number or transfer reference. */
  reference?: string;
};

export type Sale = {
  id: string;
  receiptNumber: string;
  date: string;
  partyId?: string;
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  customerEmail: string;
  paymentMethod: PaymentMethod;
  paymentReference: string;
  /** Set only when the sale was paid with several methods: the parts, summing to what was collected at the counter. */
  payments?: SalePayment[];
  deliveryStatus: DeliveryStatus;
  deliveryPlannedAt?: string;
  deliveryAddress: string;
  deliveryFeeCents: number;
  /** VAT rate of the delivery, the shop's rate frozen at sale time. Absent on older sales. */
  deliveryVatRate?: number;
  deliveryNote: string;
  depositCents?: number;
  businessName: string;
  businessOwnerName: string;
  businessAddress: string;
  businessPhone: string;
  businessSiret: string;
  note: string;
  status: "active" | "voided";
  createdAt: string;
  updatedAt: string;
  voidedAt?: string;
  reversalOfId?: string;
  /** External order id when imported from a connected website. */
  externalOrderId?: string;
};

/**
 * Frozen totals of one day of the receipts book (optional setting
 * `closeDays`). Chained by SHA-256 so that a changed closure can be detected.
 */
export type DayClosure = {
  /** Same as `day`. */
  id: string;
  /** Local day, AAAA-MM-JJ. */
  day: string;
  count: number;
  totalCents: number;
  byPayment: Partial<Record<PaymentMethod, number>>;
  /** Running total since the first closure. */
  cumulativeCents: number;
  /** Ids of the first and last book lines of the day. */
  firstLine: string;
  lastLine: string;
  hash: string;
  previousHash: string;
  createdAt: string;
};

export type Reservation = {
  id: string;
  productId: string;
  partyId: string;
  quantity: number;
  reservedAt: string;
  expiresAt: string;
  depositCents: number;
  depositPaymentMethod: PaymentMethod;
  depositReference: string;
  status: "active" | "converted" | "cancelled" | "expired";
  note: string;
  convertedSaleId?: string;
  /** External order id when imported from a connected website. */
  externalOrderId?: string;
  createdAt: string;
  updatedAt: string;
};

export type RestorationCost = {
  id: string;
  productId: string;
  kind: "materiaux" | "main_oeuvre" | "transport" | "sous_traitance" | "autre";
  date: string;
  description: string;
  amountCents: number;
  createdAt: string;
  updatedAt: string;
  voidedAt?: string;
};

export type InventorySession = {
  id: string;
  label: string;
  locationFilter: string;
  status: "draft" | "completed" | "cancelled";
  startedAt: string;
  completedAt?: string;
  note: string;
  createdAt: string;
  updatedAt: string;
};

export type InventoryCount = {
  id: string;
  sessionId: string;
  productId: string;
  expectedQuantity: number;
  countedQuantity?: number;
  note: string;
  movementId?: string;
  countedAt?: string;
  createdAt: string;
  updatedAt: string;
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
  /** Ce que recherche le client (une envie par ligne), pour le prevenir. */
  wishes?: string;
  /** Articles deja signales au client (pour ne pas le relancer deux fois). */
  notifiedProductIds?: string[];
  /** Derniere piece d'identite connue (vendeur particulier). */
  identity?: SellerIdentity;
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
  /** Liste des categories proposees (ordre d'affichage). Absent = liste par defaut. */
  categories?: string[];
  /** Marge mise en avant. Absent = calcul historique (prix tel que saisi). */
  marginMode?: MarginMode;
  /** Champs libres ajoutes aux fiches articles. */
  customFields?: CustomField[];
  /** Au-dela de ce nombre de jours en stock, une piece est signalee comme dormante. */
  dormantDays?: number;
  /** Shop under the VAT franchise (micro-entrepreneur): legal mention on receipts, no VAT lines. */
  vatExempt?: boolean;
  /** Free text printed at the bottom of every receipt (warranty, conditions, IBAN…). */
  receiptFooter?: string;
  /** Shop logo as a compressed image data URL, for receipts and labels. */
  shopLogo?: string;
  /** Show the shop logo on price labels too. */
  logoOnLabels?: boolean;
  /** Hide purchase prices and margins on shop-facing screens (articles), so customers cannot see them. */
  hidePurchasePrices?: boolean;
  /** Interface text size. */
  textSize?: TextSize;
  /** Margin scheme for second-hand goods (art. 297 A CGI): no VAT shown on the sale slip. */
  vatMarginScheme?: boolean;
  /** Receipts book: freeze days more than 7 days old (off by default). */
  closeDays?: boolean;
  /** Show the consignment (dépôt-vente) tab and windows (off by default). */
  consignment?: boolean;
  /** Colours of "Ma palette" (theme "perso"); kept even when another theme is chosen. */
  customColors?: { primary: string; second: string; paper: string };
  /** The shop answered "does it charge VAT?" (first launch or dashboard card). */
  vatAsked?: 1;
  /** Articles page layout on this computer; absent = cards. Not saved in backups. */
  articlesView?: "cartes" | "tableau";
  /** Rayons (Meubles, Vêtements…) in display order; absent = one rayon "Meubles". */
  rayons?: string[];
  /** Category name -> rayon name; a category not listed is in the first rayon. */
  categoryRayons?: Record<string, string>;
};

export type ProductRow = Product & {
  entries: number;
  exits: number;
  available: number;
  isAlert: boolean;
  isOut: boolean;
  stockValue: number;
  saleValue: number;
  potentialMargin: number;
  /** Date depuis laquelle la piece est en stock sans interruption (null si stock vide). */
  inStockSince: string | null;
  restorationCost?: number;
  reservedQuantity?: number;
  sellable?: number;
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
  saleValue: number;
  potentialMargin: number;
  monthRevenue: number;
  yearRevenue: number;
  totalRevenue: number;
  monthMargin: number;
  yearMargin: number;
  totalMargin: number;
  /** Les trois lectures de la marge, pour les afficher cote a cote. */
  margins?: { month: MarginSet; year: MarginSet; total: MarginSet };
  monthSales: number;
  months: MonthPoint[];
};

export type WebOrderKind = "sale" | "reservation";
export type WebOrderStatus = "imported" | "conflict" | "dismissed";

export type WebOrder = {
  externalOrderId: string;
  kind: WebOrderKind;
  status: WebOrderStatus;
  localId?: string;
  receiptNumber?: string;
  errorMessage?: string;
  payload: unknown;
  createdAt: string;
  updatedAt: string;
};
