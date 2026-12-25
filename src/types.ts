import type { CountryCode, CurrencyCode } from './lib/westAfrica';

export type { CountryCode, CurrencyCode };

/**
 * Sierra Leone's provinces. Stores in the other West African countries keep their own
 * region or city in the same field, so it is typed as any text beyond these four.
 */
export type Province = 'Western Area' | 'Southern Province' | 'Northern Province' | 'Eastern Province' | (string & {});

/** The visitor's chosen marketplace experience. */
export type VisitorIntent = 'buyer' | 'service' | 'seller';

export interface LocationNode {
  id: string;
  name: string;
  province: Province;
  transitTime: string;
  /** In the destination country's currency (leones for Sierra Leone's delivery areas). */
  deliveryFeeSLE: number;
  hubName: string;
  /** Destinations outside Sierra Leone: the seller delivers, inside this country. */
  country?: CountryCode;
}

export type Category = 
  | 'All'
  | 'Solar & Power'
  | 'Phones & Tablets'
  | 'Electronics & Audio'
  | 'Home & Living'
  | 'Fashion & Footwear'
  | 'Groceries & Non-Perishables'
  | 'Home & Office Furniture'
  | 'Appliances & Utensils'
  | 'Beauty, Perfumes & Hygiene'
  | 'Baby & Kids Toys'
  | 'Sports Gears & Jerseys'
  | 'Power Tools & Safety Gear'
  | 'Vehicles & E-Bikes'
  | 'Books, Art & Stationery'
  | 'Blue Collar Services'
  | 'Others';

export type ItemCondition = 'brand_new' | 'like_new' | 'used';

export interface Product {
  id: string;
  title: string;
  category: Category;
  /**
   * The price in the listing's own currency (`currency`, or its country's). The field
   * keeps its old name because every Sierra Leone listing is in leones; a store in Lagos
   * prices in naira and a store in Dakar in CFA francs.
   */
  priceSLE: number;
  originalPriceSLE: number;
  /** Where the seller is. Missing on older listings, which are all Sierra Leone. */
  country?: CountryCode;
  currency?: CurrencyCode;
  discountPercent?: number;
  rating: number;
  reviewCount: number;
  soldCount: number;
  stockCount: number;
  image: string;
  additionalImages?: string[];
  sellerName: string;
  sellerLocation: string;
  isVerifiedSeller: boolean;
  sellerRating: number;
  isFlashDeal?: boolean;
  description: string;
  specifications: Record<string, string>;
  features: string[];
  storeId?: string;
  condition?: ItemCondition;
  sellerType?: 'store' | 'individual';
  sellerPhone?: string;
  /** When it went on sale. The shop shows the newest first. */
  listedAt?: string;
}

/** Where an order stands. `completed` and `refunded` are what ABU support decided. */
export type OrderStatus =
  | 'placed'
  | 'packed'
  | 'in_transit'
  | 'delivered'
  | 'completed'
  | 'cancelled'
  | 'disputed'
  | 'refunded';

export interface CartItem {
  product: Product;
  quantity: number;
  /** The chosen size/variant, for listings that offer options. */
  variant?: string;
  /** On a stored order: the seller could not send this line, or the order was cancelled. */
  cancelled?: boolean;
}

/** `anbarr` is the buyer's Anbarr Pay wallet; the others are mobile money and cash. */
export type PaymentMethod = 'anbarr' | 'orange' | 'afrimoney' | 'cash';
export type MobileMoneyProvider = PaymentMethod;

/**
 * Cash orders stay `pending_delivery_inspection` until the rider is paid. Orders paid
 * online move through Anbarr Pay: awaiting_payment → processing → paid (or failed,
 * expired, cancelled). Older rows may still carry the legacy values.
 */
export type PaymentStatus =
  | 'pending_delivery_inspection'
  | 'awaiting_payment'
  | 'processing'
  | 'paid'
  | 'failed'
  | 'expired'
  | 'cancelled'
  | 'refunded'
  | 'pending'
  | 'authorized'
  | 'completed';

/** What the checkout shows while an online payment is in progress. */
export interface OrderPaymentView {
  status: PaymentStatus;
  method: 'anbarr' | 'orange' | 'afrimoney';
  attempt: number;
  instruction: string | null;
  /** Anbarr Pay's page for an open wallet payment. */
  checkoutUrl?: string | null;
  /** Opens the buyer's Anbarr Pay app, where the payment waits for their PIN. */
  appUrl?: string | null;
  /** Anbarr Pay's checkout to show inside this page (code and PIN typed into Anbarr Pay's frame). */
  embedUrl?: string | null;
  /** The only page origin the frame may be shown on; the frame's messages come from embedUrl's origin. */
  embedOrigin?: string | null;
  /** The last digits of the phone number whose app was asked to approve it. */
  askedOn?: string | null;
  /** The buyer turned it down in their app; it can be sent again. */
  declined?: boolean;
  message: string;
  canRetry: boolean;
  updatedAt: string;
}

export interface Order {
  id: string;
  items: CartItem[];
  /** Amounts are in `currency`: leones for Sierra Leone, the local currency elsewhere. */
  subtotalSLE: number;
  deliveryFeeSLE: number;
  totalSLE: number;
  /** The country the order is delivered in and its currency; Sierra Leone when missing. */
  country?: CountryCode;
  currency?: CurrencyCode;
  recipientName: string;
  phone: string;
  destination: LocationNode;
  streetAddress: string;
  landmark?: string;
  paymentMethod: MobileMoneyProvider;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  /** The status exactly as stored; older orders use a few words of their own. */
  shipmentStatus?: string;
  /** 'service' is the payment for an artisan's job; everything else is a parcel. */
  kind?: 'goods' | 'service';
  /** DealGuard is holding the buyer's payment. */
  paymentHeld?: boolean;
  /** What went back to the buyer, and whether it is still on its way. */
  refundedSLE?: number;
  refundPending?: boolean;
  /** From when the buyer may take back the money for a parcel that has not arrived (absent when they may not). */
  refundOpensAt?: string;
  cancelledBy?: 'buyer' | 'seller' | 'system' | 'support';
  cancelReason?: string;
  /** Courier carrying the parcel, once the merchant has dispatched it. */
  riderName?: string;
  riderPhone?: string;
  dispatchedAt?: string;
  deliveredAt?: string;
  /** Who said the parcel was handed over: the buyer, the rider or the merchant. */
  deliveryConfirmedBy?: 'customer' | 'rider' | 'merchant';
  placedAt: string;
  estimatedDelivery: string;
  trackingNumber: string;
  /**
   * Timestamped milestones from the tracking endpoint. Locally placed orders may not have
   * them until the order is read back from the server.
   */
  timeline?: Array<{
    status: string;
    label: string;
    at: string | null;
    message: string | null;
  }>;
  /** The destination hub's promised delivery window, counted from dispatch. */
  eta?: { from: string; to: string } | null;
}

// ----------------------------------------------------
// VENDOR STORE TRACK
// ----------------------------------------------------
export interface VendorStore {
  id: string;
  name: string;
  slug: string;
  tagline: string;
  description: string;
  locationHub: string;
  province: Province;
  streetAddress: string;
  phone: string;
  isVerified: boolean;
  rating: number;
  reviewsCount: number;
  totalSales: number;
  establishedYear: number;
  logo: string;
  coverImage?: string;
  productCount: number;
  /** Where the store trades; Sierra Leone when missing. */
  country?: CountryCode;
  /** When the store went live (ISO). Seeded directory entries have no go-live date. */
  createdAt?: string;
}

// ----------------------------------------------------
// BLUE-COLLAR SERVICE TRACK
// ----------------------------------------------------
export type TradeCategory = 
  | 'Solar & Inverter Technician'
  | 'Electrician & Generator'
  | 'AC & Refrigeration'
  | 'Plumbing & Water Tanks'
  | 'Auto Mechanic & Diagnostics'
  | 'Carpentry & Masonry'
  | 'Phone & Laptop Repair';

export interface BlueCollarService {
  id: string;
  /** Where the provider works; the fee is in this country's currency (Sierra Leone when absent). */
  country?: CountryCode;
  title: string;
  tradeCategory: TradeCategory;
  providerName: string;
  phone: string;
  whatsapp?: string;
  payoutProvider: MobileMoneyProvider;
  experienceYears: number;
  locationHub: string;
  province: Province;
  coverageAreas: string[];
  calloutFeeSLE: number;
  pricingModel: 'flat_callout' | 'hourly' | 'per_job';
  /** The average of real customers' stars, 0 until the first one. */
  rating: number;
  reviewCount?: number;
  /** Jobs completed through ABU. */
  completedJobs: number;
  isAvailableNow: boolean;
  avatar: string;
  description: string;
  skills: string[];
  certification?: string;
}

export type JobSide = 'customer' | 'artisan';

/** What the person looking at a job can do next. */
export type JobAction =
  // The artisan.
  | 'accept'
  | 'decline'
  | 'reprice'
  | 'start'
  | 'finish'
  | 'give_up'
  // The customer.
  | 'pay'
  | 'pay_online'
  | 'pay_cash'
  | 'cancel'
  | 'confirm'
  | 'report'
  | 'review';

/** A job: what a customer asked an artisan to do, and where it stands, as one of the two sees it. */
export interface ServiceJob {
  id: string;
  side: JobSide;
  /** `done` is the artisan's word; `completed` means the customer agreed, or let the time pass. */
  status:
    | 'requested'
    | 'undelivered'
    | 'accepted'
    | 'declined'
    | 'started'
    | 'done'
    | 'completed'
    | 'cancelled'
    | 'disputed'
    | 'refunded';
  serviceId: string;
  serviceTitle: string;
  /** The other person, and the number to call them on. */
  name: string;
  phone: string;
  avatar?: string;
  location: string;
  preferredTime?: string;
  issueDescription?: string;
  calloutFee: number;
  /** Set by the artisan when they accept. */
  price: number | null;
  currency: CurrencyCode;
  paymentMethod: 'cash' | 'anbarr';
  /** Where the customer's money is. */
  money: 'none' | 'to_pay' | 'cash' | 'held' | 'released' | 'returning' | 'returned';
  /** What has gone back to the customer, or is on its way. */
  refunded: number;
  orderId: string | null;
  /** The ABU-SL-… number to quote to support, once the job is accepted. */
  number: string | null;
  note?: string;
  reason?: string;
  closedBy?: 'customer' | 'artisan' | 'system' | 'support';
  createdAt: string;
  updatedAt: string;
  /** When DealGuard pays the artisan if the customer says nothing. */
  releaseAt: string | null;
  can: JobAction[];
  reviewed: boolean;
}

// ----------------------------------------------------
// PROPERTY, LAND & VEHICLE TRACK
// ----------------------------------------------------
export type ListingKind = 'airbnb' | 'estate' | 'land' | 'vehicle';

/** How the asking price is charged: nightly short-let, monthly rent, or a one-off sale. */
export type ListingPriceUnit = 'night' | 'month' | 'total';

export type ListingDocumentStatus = 'verified' | 'pending' | 'missing';

export interface ListingDocument {
  name: string;
  /** Who issued it, e.g. the Lands Ministry or the Sierra Leone Police (for vehicle papers). */
  issuer: string;
  status: ListingDocumentStatus;
}

export interface ListingImage {
  /** Absolute CDN/storage URL, or a path relative to VITE_LISTING_IMAGE_CDN_BASE. */
  url: string;
  /** Photographer / uploader credit shown with the photo. */
  credit: string;
  /** Licence label, e.g. "CC BY-SA 3.0". */
  license?: string;
  /** Original file page, for full attribution. */
  sourceUrl?: string;
}

export interface PropertyListing {
  id: string;
  kind: ListingKind;
  title: string;
  subtitle: string;
  district: string;
  area: string;
  province: Province;
  /** Listing photos, cover first. Empty or missing falls back to gradient artwork. */
  images?: ListingImage[];
  priceSLE: number;
  priceUnit: ListingPriceUnit;
  negotiable: boolean;
  /** Short headline facts, e.g. Bedrooms / Bathrooms / Year / Fuel. */
  highlights: Record<string, string>;
  /** Footprint for property, payload or seating for vehicles. */
  sizeLabel: string;
  capacityLabel: string;
  documents: ListingDocument[];
  features: string[];
  description: string;
  ownerName: string;
  ownerType: 'agency' | 'owner' | 'dealer';
  phone: string;
  whatsapp?: string;
  /** Only from real customers: 0 stars and 0 reviews until somebody leaves one. */
  rating: number;
  reviews: number;
  isVerified: boolean;
  availableNow: boolean;
  listedAt: string;
}

export type ViewMode = 'marketplace' | 'services' | 'stores' | 'property' | 'credits' | 'privacy' | 'delete-account';

// ----------------------------------------------------
// USER AUTHENTICATION (WHATSAPP, GOOGLE, APPLE, PHONE)
// ----------------------------------------------------
export interface UserProfile {
  id: string;
  name: string;
  whatsappNumber?: string;
  phoneNumber?: string;
  email?: string;
  provider: 'whatsapp' | 'google' | 'facebook' | 'apple' | 'phone' | 'email' | 'clerk';
  isVerified: boolean;
  avatar?: string;
  preferredCity?: string;
  role: 'buyer' | 'merchant' | 'artisan';
  joinedAt: string;
}


