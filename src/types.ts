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
}

export interface CartItem {
  product: Product;
  quantity: number;
  /** The chosen size/variant, for listings that offer options. */
  variant?: string;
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
  orderStatus: 'placed' | 'packed' | 'in_transit' | 'delivered';
  /**
   * The stored status, which is richer than the four stages above (confirmed, handed to
   * rider, completed). Shown to the buyer when the exact label is known.
   */
  shipmentStatus?: string;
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
  payoutProvider: MobileMoneyProvider;
  payoutPhone: string;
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
  rating: number;
  completedJobs: number;
  isAvailableNow: boolean;
  avatar: string;
  description: string;
  skills: string[];
  certification?: string;
}

export interface ServiceBooking {
  id: string;
  serviceId: string;
  serviceTitle: string;
  providerName: string;
  providerPhone: string;
  customerName: string;
  customerPhone: string;
  location: string;
  preferredTime: string;
  issueDescription: string;
  calloutFeeSLE: number;
  paymentMethod: MobileMoneyProvider;
  status: 'pending' | 'accepted' | 'completed';
  createdAt: string;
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


