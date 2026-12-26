import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';
import {
  buildListingApprovalEmail,
  buildStoreApprovalEmail,
  sendStoreSubmitted,
  sendStoreApproved,
  sendStoreRejected,
  sendListingSubmitted,
  sendListingApproved,
  sendListingRejected,
  type BuiltEmail,
  type MailResult,
} from './mailer.js';
import { categorizeProduct } from '../src/lib/autoCategory.js';
import type { VendorStore, Product, BlueCollarService } from '../src/types.js';
import { countryInfo, currencyOf, toCountryCode, type CountryCode } from '../src/lib/westAfrica.js';

export type SubmissionStatus = 'pending' | 'approved' | 'rejected';
/** Store applications, single-item listings and artisan registrations share one queue. */
export type SubmissionKind = 'store' | 'product' | 'service';

/** What a store application keeps in `payload`: the country the store trades in. */
export interface StorePayload {
  country: CountryCode;
}

/** The country a store application trades in; older applications are Sierra Leone's. */
export function storeCountry(row: Pick<SubmissionRow, 'payload'>): CountryCode {
  const payload = row.payload as { country?: unknown } | null;
  return toCountryCode(payload?.country);
}

export interface SubmissionRow {
  id: string;
  kind: SubmissionKind;
  /** The normalised Product/BlueCollarService saved for a listing submission. */
  /** The listing for product/service rows; for a store, where it trades. */
  payload: Product | BlueCollarService | StorePayload | null;
  owner_id: string | null;
  owner_email: string;
  owner_name: string | null;
  name: string;
  slug: string;
  tagline: string | null;
  description: string | null;
  location_hub: string | null;
  province: string | null;
  street_address: string | null;
  phone: string;
  payout_provider: string | null;
  payout_phone: string | null;
  logo: string | null;
  status: SubmissionStatus;
  review_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_store_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface SubmissionInput {
  name?: string;
  tagline?: string;
  description?: string;
  locationHub?: string;
  province?: string;
  streetAddress?: string;
  phone?: string;
  payoutProvider?: string;
  payoutPhone?: string;
  logo?: string;
  /** One of the 16 West African country codes; Sierra Leone when missing. */
  country?: string;
}

export interface Actor {
  id: string;
  email?: string | null;
  name?: string | null;
  role?: string | null;
}

/** A row on its way into the queue; review columns are filled in by the decision. */
export type SubmissionInsert = Omit<
  SubmissionRow,
  'id' | 'review_note' | 'reviewed_by' | 'reviewed_at' | 'created_store_id'
> & { id?: string };

/** The columns an admin decision writes. */
export interface SubmissionDecision {
  status: 'approved' | 'rejected';
  review_note: string | null;
  reviewed_by: string;
  reviewed_at: string;
  updated_at: string;
  created_store_id?: string | null;
}

/**
 * The persistence side of the queue, narrowed to the operations the lifecycle needs.
 * Production uses Supabase; tests pass an in-memory implementation so a submission can
 * be followed from pending to public without touching a live database.
 */
export interface SubmissionStore {
  insert(row: SubmissionInsert): Promise<{ data: SubmissionRow | null; error: string | null }>;
  find(id: string): Promise<{ data: SubmissionRow | null; error: string | null }>;
  /** Everything this person sent in, newest first. Old rows carry only their email. */
  listForOwner(owner: Pick<Actor, 'id' | 'email'>): Promise<{ data: SubmissionRow[] | null; error: string | null }>;
  list(status?: SubmissionStatus): Promise<{ data: SubmissionRow[] | null; error: string | null }>;
  /** Flips a row only while it is still pending; null means another review won the race. */
  decide(id: string, decision: SubmissionDecision): Promise<{ data: SubmissionRow | null; error: string | null }>;
  /** Approved rows of one kind, newest decision first. */
  listApproved(kind: SubmissionKind): Promise<{ data: SubmissionRow[] | null; error: string | null }>;
  /** Rewrites the note on an approved row without touching the decision itself. */
  updateNote(id: string, note: string | null): Promise<{ data: SubmissionRow | null; error: string | null }>;
}

/** Mail operations used by the lifecycle, injectable so tests never send real email. */
export interface SubmissionMailer {
  storeSubmitted: typeof sendStoreSubmitted;
  storeApproved: typeof sendStoreApproved;
  storeRejected: typeof sendStoreRejected;
  listingSubmitted: typeof sendListingSubmitted;
  listingApproved: typeof sendListingApproved;
  listingRejected: typeof sendListingRejected;
}

/** Optional collaborators; production omits this and gets Supabase plus the real mailer. */
export interface SubmissionSeams {
  store?: SubmissionStore;
  mailer?: SubmissionMailer;
  /**
   * Last check before an application goes live. Returns a sentence for the admin when it may not
   * be approved yet (a seller without a linked Anbarr Pay account), or null.
   */
  publishBlocker?: (row: SubmissionRow) => Promise<string | null>;
}

const supabaseStore: SubmissionStore = {
  async insert(row) {
    const { data, error } = await supabaseAdmin
      .from('store_submissions')
      .insert(row as Record<string, unknown>)
      .select('*')
      .single();
    return { data: (data as SubmissionRow | null) ?? null, error: error?.message ?? null };
  },

  async find(id) {
    const { data, error } = await supabaseAdmin
      .from('store_submissions')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    return { data: (data as SubmissionRow | null) ?? null, error: error?.message ?? null };
  },

  async listForOwner(owner) {
    const mine = () => supabaseAdmin.from('store_submissions').select('*').order('created_at', { ascending: false });
    const [byId, byEmail] = await Promise.all([
      mine().eq('owner_id', owner.id),
      owner.email ? mine().is('owner_id', null).eq('owner_email', owner.email) : null,
    ]);
    const error = byId.error ?? byEmail?.error;
    if (error) return { data: null, error: error.message };
    return { data: [...(byId.data ?? []), ...(byEmail?.data ?? [])] as SubmissionRow[], error: null };
  },

  async list(status) {
    let query = supabaseAdmin
      .from('store_submissions')
      .select('*')
      .order('created_at', { ascending: false });
    if (status) query = query.eq('status', status);
    const { data, error } = await query;
    return { data: (data as SubmissionRow[] | null) ?? null, error: error?.message ?? null };
  },

  async decide(id, decision) {
    const { data, error } = await supabaseAdmin
      .from('store_submissions')
      .update(decision)
      .eq('id', id)
      .eq('status', 'pending')
      .select('*')
      .single();
    return { data: (data as SubmissionRow | null) ?? null, error: error?.message ?? null };
  },

  async listApproved(kind) {
    const { data, error } = await supabaseAdmin
      .from('store_submissions')
      .select('*')
      .eq('kind', kind)
      .eq('status', 'approved')
      .order('reviewed_at', { ascending: false });
    return { data: (data as SubmissionRow[] | null) ?? null, error: error?.message ?? null };
  },

  async updateNote(id, note) {
    const { data, error } = await supabaseAdmin
      .from('store_submissions')
      // Status is part of the filter so a note can never land on an undecided row.
      .update({ review_note: note, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('status', 'approved')
      .select('*')
      .single();
    return { data: (data as SubmissionRow | null) ?? null, error: error?.message ?? null };
  },
};

const defaultMailer: SubmissionMailer = {
  storeSubmitted: sendStoreSubmitted,
  storeApproved: sendStoreApproved,
  storeRejected: sendStoreRejected,
  listingSubmitted: sendListingSubmitted,
  listingApproved: sendListingApproved,
  listingRejected: sendListingRejected,
};

const storeFor = (seams?: SubmissionSeams): SubmissionStore => seams?.store ?? supabaseStore;
const mailerFor = (seams?: SubmissionSeams): SubmissionMailer => seams?.mailer ?? defaultMailer;

/**
 * The site owner's address is always an admin. `ADMIN_EMAILS` would cover this too, but
 * the deployment does not carry that variable yet and the profile row that could hold
 * the role only exists after a first signed-in load, which left the dashboard
 * unreachable. Extra operators can still be added through `ADMIN_EMAILS`.
 */
const OWNER_ADMIN_EMAILS = ['fouadbabasiekamara@gmail.com'];

/** Admin access: an `admin` role, an owner address, or an address listed in ADMIN_EMAILS. */
export function isAdmin(actor: Actor | null): boolean {
  if (!actor) return false;
  if (actor.role === 'admin') return true;
  return !!actor.email && adminEmails().includes(actor.email.toLowerCase());
}

/**
 * The owner and every allow-listed admin address. ADMIN_EMAIL (singular) is the name older
 * deployments carried; both work so an operator is not locked out by one variable's spelling.
 */
export function adminEmails(): string[] {
  return [
    ...new Set(
      [
        ...OWNER_ADMIN_EMAILS,
        ...(process.env.ADMIN_EMAILS || '').split(','),
        ...(process.env.ADMIN_EMAIL || '').split(','),
      ]
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 60) || 'store';
}

/** Rejects free-form strings that are obviously unusable, keeping the payload small. */
function clean(value: unknown, max = 200): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

export class SubmissionError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = 'BAD_REQUEST') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Files a submitted product under a storefront section. A real category chosen by the
 * seller is kept; a blank or "Others" listing is placed from its own wording, so approval
 * cannot publish an item that no section would show.
 */
function withAutoCategory(product: Product): Product {
  return {
    ...product,
    category: categorizeProduct({
      category: product.category,
      title: product.title,
      description: product.description,
      keywords: Object.values(product.specifications ?? {}),
    }) as Product['category'],
  };
}

/**
 * Submits a single-item listing or an artisan registration for review. The item is
 * normalised by the caller and stored whole in `payload`, so approval only has to flip
 * the status; the catalog reads approved payloads back on every request.
 */
export async function createListingSubmission(
  kind: 'product' | 'service',
  item: Product | BlueCollarService,
  owner: Actor,
  seams?: SubmissionSeams,
): Promise<{ submission: SubmissionRow; mail: MailResult }> {
  const ownerEmail = owner.email?.trim();
  if (!ownerEmail) {
    throw new SubmissionError('Your account has no email address, so we cannot record the submission', 400, 'NO_OWNER_EMAIL');
  }

  const name = clean(item.title, 120);
  if (!name) throw new SubmissionError('A title is required', 400, 'MISSING_NAME');
  // A listing is priced in its seller's currency, which follows from the country; a
  // currency sent with the listing is not trusted.
  const country = toCountryCode((item as { country?: unknown }).country);
  const payload =
    kind === 'product'
      ? { ...withAutoCategory(item as Product), country, currency: currencyOf(country) }
      : { ...(item as BlueCollarService), country };
  const phone = clean('phone' in item ? item.phone : (item as Product).sellerPhone, 40) || 'N/A';
  const image = clean('image' in item ? item.image : item.avatar, 400);
  const logo = image;
  const now = new Date().toISOString();

  const { data, error } = await storeFor(seams).insert({
    kind,
    payload,
    owner_id: owner.id,
    owner_email: ownerEmail,
    owner_name: clean(owner.name, 120),
    name,
    slug: slugify(name),
    tagline: kind === 'product' ? (payload as Product).category : (payload as BlueCollarService).tradeCategory,
    description: clean(item.description, 2000),
    location_hub: clean('locationHub' in payload ? payload.locationHub : payload.sellerLocation, 120),
    province: null,
    street_address: null,
    phone,
    payout_provider: null,
    payout_phone: null,
    logo,
    status: 'pending',
    created_at: now,
    updated_at: now,
  });

  if (error || !data) {
    throw new SubmissionError(`Could not save the listing: ${error || 'unknown error'}`, 500, 'DB_ERROR');
  }

  const submission = data;
  const mail = await mailerFor(seams).listingSubmitted({
    to: ownerEmail,
    ownerName: submission.owner_name,
    itemName: submission.name,
    kind,
  });

  return { submission, mail };
}

/**
 * Creates a pending submission and emails the merchant a receipt. The store does
 * not exist yet — it only becomes visible once an admin approves it.
 */
export async function createSubmission(
  input: SubmissionInput,
  owner: Actor | null,
  seams?: SubmissionSeams,
): Promise<{ submission: SubmissionRow; mail: MailResult }> {
  // The queue belongs to an account, so a submission without one can never be reviewed.
  if (!owner?.id) {
    throw new SubmissionError('Please sign in to apply for a store', 401, 'UNAUTHENTICATED');
  }
  const name = clean(input.name, 120);
  const phone = clean(input.phone, 40);

  if (!name) throw new SubmissionError('Store name is required', 400, 'MISSING_NAME');
  if (!phone) throw new SubmissionError('A contact phone number is required', 400, 'MISSING_PHONE');
  if (!/^\+?[0-9 ()-]{7,20}$/.test(phone)) {
    throw new SubmissionError('That phone number does not look valid', 400, 'INVALID_PHONE');
  }

  const ownerEmail = owner.email?.trim();
  if (!ownerEmail) {
    throw new SubmissionError('Your account has no email address, so we cannot send a decision', 400, 'NO_OWNER_EMAIL');
  }

  // One store per person: the dashboard, its orders and its wallet all belong to that store.
  const { data: sent, error: existingError } = await storeFor(seams).listForOwner(owner);
  if (existingError) {
    throw new SubmissionError(`Could not check existing applications: ${existingError}`, 500, 'DB_ERROR');
  }
  const stores = (sent || []).filter((row) => row.kind === 'store');
  const live = stores.find((row) => row.status === 'approved');
  if (live) {
    throw new SubmissionError(
      `You already have a store on ABU: "${live.name}". Change it under My Store, or delete it there first.`,
      409,
      'STORE_EXISTS',
    );
  }
  const waiting = stores.find((row) => row.status === 'pending');
  if (waiting) {
    throw new SubmissionError(
      `You already have a pending application for "${waiting.name}". Please wait for a decision.`,
      409,
      'ALREADY_PENDING',
    );
  }

  const slug = slugify(name);
  const now = new Date().toISOString();

  const country = toCountryCode(input.country);
  const { data, error } = await storeFor(seams).insert({
    kind: 'store',
    payload: { country },
    owner_id: owner.id,
    owner_email: ownerEmail,
    owner_name: clean(owner.name, 120),
    name,
    slug,
    tagline: clean(input.tagline, 160),
    description: clean(input.description, 2000),
    location_hub: clean(input.locationHub, 120),
    province: clean(input.province, 80),
    street_address: clean(input.streetAddress, 240),
    phone,
    payout_provider: clean(input.payoutProvider, 40),
    payout_phone: clean(input.payoutPhone, 40) || phone,
    logo: clean(input.logo, 400),
    status: 'pending',
    created_at: now,
    updated_at: now,
  });

  if (error || !data) {
    throw new SubmissionError(`Could not save your application: ${error || 'unknown error'}`, 500, 'DB_ERROR');
  }

  const submission = data;
  const mail = await mailerFor(seams).storeSubmitted({
    to: ownerEmail,
    ownerName: submission.owner_name,
    storeName: submission.name,
    storeId: submission.id,
  });

  return { submission, mail };
}

/** Everything one person sent in: their store, single items and services. */
export async function ownSubmissions(owner: Actor, seams?: SubmissionSeams): Promise<SubmissionRow[]> {
  const { data, error } = await storeFor(seams).listForOwner(owner);
  if (error) throw new SubmissionError(`Could not load submissions: ${error}`, 500, 'DB_ERROR');
  return data || [];
}

export async function listSubmissions(status?: SubmissionStatus, seams?: SubmissionSeams): Promise<SubmissionRow[]> {
  const { data, error } = await storeFor(seams).list(status);
  if (error) throw new SubmissionError(`Could not load submissions: ${error}`, 500, 'DB_ERROR');
  return data || [];
}

async function loadPending(id: string, seams?: SubmissionSeams): Promise<SubmissionRow> {
  const { data, error } = await storeFor(seams).find(id);
  if (error) throw new SubmissionError(`Could not load the application: ${error}`, 500, 'DB_ERROR');
  if (!data) throw new SubmissionError('Application not found', 404, 'NOT_FOUND');
  if (data.status !== 'pending') {
    throw new SubmissionError(`This application was already ${data.status}`, 409, 'ALREADY_REVIEWED');
  }
  return data;
}

/**
 * A decision writes only while the row is still pending, so it can lose to a reviewer
 * working at the same time. Re-read on failure: the losing reviewer should be told the
 * application is already reviewed (409), not shown a database error (500).
 */
async function conflictedDecision(id: string, seams?: SubmissionSeams): Promise<SubmissionError | null> {
  const { data } = await storeFor(seams).find(id);
  return data && data.status !== 'pending'
    ? new SubmissionError(`This application was already ${data.status}`, 409, 'ALREADY_REVIEWED')
    : null;
}

/** The id a listing goes live under: the one saved with it, or one made from the application. */
function approvedListingId(row: SubmissionRow): string {
  return row.payload && 'id' in row.payload ? String(row.payload.id) : `listing-${row.id.slice(0, 8)}`;
}

/** The price saved with a single-item listing, for the approval email's share message. */
function listingPrice(row: SubmissionRow): number | null {
  const price = row.payload && 'priceSLE' in row.payload ? Number(row.payload.priceSLE) : NaN;
  return Number.isFinite(price) && price > 0 ? price : null;
}

/** Approves a pending submission, making the store visible, and emails the merchant. */
export async function approveSubmission(
  id: string,
  reviewer: Actor,
  note?: string,
  seams?: SubmissionSeams,
): Promise<{ submission: SubmissionRow; mail: MailResult }> {
  const row = await loadPending(id, seams);
  const blocker = seams?.publishBlocker ? await seams.publishBlocker(row) : null;
  if (blocker) throw new SubmissionError(blocker, 409, 'SELLER_ANBARR_REQUIRED');
  const storeId = row.kind === 'store' ? `store-${row.id.slice(0, 8)}` : approvedListingId(row);
  const now = new Date().toISOString();

  const { data, error } = await storeFor(seams).decide(id, {
    status: 'approved',
    created_store_id: storeId,
    review_note: clean(note, 1000),
    reviewed_by: reviewer.id,
    reviewed_at: now,
    updated_at: now,
  });

  if (error || !data) {
    const conflict = await conflictedDecision(id, seams);
    if (conflict) throw conflict;
    throw new SubmissionError(`Could not approve the application: ${error || 'unknown error'}`, 500, 'DB_ERROR');
  }

  const submission = data;
  // The decision changes what the public catalog should show immediately.
  invalidateApprovedCache(submission.kind);
  const mail: MailResult = submission.kind === 'store'
    ? await mailerFor(seams).storeApproved({
        to: submission.owner_email,
        ownerName: submission.owner_name,
        storeName: submission.name,
        storeId,
        storeSlug: submission.slug,
        // An approval note is part of the decision, so it travels with the email too.
        note: submission.review_note,
      })
    : await mailerFor(seams).listingApproved({
        to: submission.owner_email,
        ownerName: submission.owner_name,
        itemName: submission.name,
        kind: submission.kind,
        note: submission.review_note,
        productId: submission.kind === 'product' ? storeId : null,
        priceSLE: listingPrice(submission),
      });

  return { submission, mail };
}

/**
 * Builds the exact approval email an admin is about to send, without sending it. The note
 * comes from the approval form, so the preview matches the message the merchant receives.
 */
export async function previewApprovalEmail(
  id: string,
  note: string,
  seams?: SubmissionSeams,
): Promise<BuiltEmail> {
  const row = await loadPending(id, seams);
  if (row.kind === 'store') {
    return buildStoreApprovalEmail({
      to: row.owner_email,
      ownerName: row.owner_name,
      storeName: row.name,
      storeId: `store-${row.id.slice(0, 8)}`,
      storeSlug: row.slug,
      note: clean(note, 1000),
    });
  }
  return buildListingApprovalEmail({
    to: row.owner_email,
    ownerName: row.owner_name,
    itemName: row.name,
    kind: row.kind,
    note: clean(note, 1000),
    productId: row.kind === 'product' ? approvedListingId(row) : null,
    priceSLE: listingPrice(row),
  });
}

/**
 * Adds, edits or clears the review note on an already approved application. The decision
 * itself is untouched: status, reviewer and decision time all stay as they were, so the
 * merchant's approval does not move when an admin clarifies the note afterwards.
 */
export async function updateApprovalNote(
  id: string,
  note: string,
  seams?: SubmissionSeams,
): Promise<SubmissionRow> {
  const { data: row, error } = await storeFor(seams).find(id);
  if (error) throw new SubmissionError(`Could not load the application: ${error}`, 500, 'DB_ERROR');
  if (!row) throw new SubmissionError('Application not found', 404, 'NOT_FOUND');
  if (row.status !== 'approved') {
    throw new SubmissionError(
      'Only an approved application can have its note edited',
      409,
      'NOT_APPROVED',
    );
  }

  // An empty note is a deliberate clear, which `clean` records as null.
  const { data, error: updateError } = await storeFor(seams).updateNote(id, clean(note, 1000));
  if (updateError || !data) {
    throw new SubmissionError(`Could not save the note: ${updateError || 'unknown error'}`, 500, 'DB_ERROR');
  }
  return data;
}

/** Rejects a pending submission with a required reason and emails the merchant. */
export async function rejectSubmission(
  id: string,
  reviewer: Actor,
  note: string,
  seams?: SubmissionSeams,
): Promise<{ submission: SubmissionRow; mail: MailResult }> {
  const reason = clean(note, 1000);
  if (!reason) {
    throw new SubmissionError('A reason is required so the merchant knows what to fix', 400, 'MISSING_REASON');
  }

  const row = await loadPending(id, seams);
  const now = new Date().toISOString();

  const { data, error } = await storeFor(seams).decide(id, {
    status: 'rejected',
    review_note: reason,
    reviewed_by: reviewer.id,
    reviewed_at: now,
    updated_at: now,
  });

  if (error || !data) {
    const conflict = await conflictedDecision(id, seams);
    if (conflict) throw conflict;
    throw new SubmissionError(`Could not reject the application: ${error || 'unknown error'}`, 500, 'DB_ERROR');
  }

  const submission = data;
  const mail: MailResult = submission.kind === 'store'
    ? await mailerFor(seams).storeRejected({
        to: submission.owner_email,
        ownerName: submission.owner_name,
        storeName: submission.name,
        storeId: row.id,
        note: reason,
      })
    : await mailerFor(seams).listingRejected({
        to: submission.owner_email,
        ownerName: submission.owner_name,
        itemName: submission.name,
        kind: submission.kind,
        note: reason,
      });

  return { submission, mail };
}

/**
 * An approved application as the public store it became. Anyone can read this, so it leaves out
 * where the seller is paid, and it claims nothing the seller did not write.
 */
export function submissionToStore(row: SubmissionRow): VendorStore {
  const country = storeCountry(row);
  const city = countryInfo(country).mainCity;
  const inSierraLeone = country === 'SL';
  return {
    id: row.created_store_id || `store-${row.id.slice(0, 8)}`,
    name: row.name,
    slug: row.slug,
    tagline: row.tagline || '',
    description: row.description || '',
    locationHub: row.location_hub || (inSierraLeone ? 'Freetown Central' : city),
    province: (row.province as VendorStore['province']) || (inSierraLeone ? 'Western Area' : city),
    streetAddress: row.street_address || city,
    phone: row.phone,
    isVerified: true,
    // A brand-new store has no buyer ratings yet; the storefront reads the real average
    // from `order_reviews` and shows "no ratings" until someone has received an order.
    rating: 0,
    reviewsCount: 0,
    totalSales: 0,
    establishedYear: new Date(row.created_at).getFullYear(),
    logo: row.logo || '/abu-logo.svg',
    productCount: 0,
    // Go-live date, so the storefront can mark recently approved merchants as new.
    createdAt: row.reviewed_at || row.created_at,
    country,
  };
}

/**
 * The public catalog reads approved rows on every request. The first query in a fresh
 * process pays a TLS handshake to Supabase (several seconds), so results are cached
 * briefly and cleared whenever an admin decision changes what is live. Listings change
 * rarely and are the expensive read; stores are approval-critical and should surface
 * quickly on every server instance.
 */
const LISTING_CACHE_TTL_MS = 5 * 60_000;
const STORE_CACHE_TTL_MS = 30_000;
const approvedCache = new Map<string, { at: number; data: unknown[] }>();

function cached<T>(key: string): T[] | null {
  const entry = approvedCache.get(key);
  if (!entry) return null;
  const ttl = key === 'stores' ? STORE_CACHE_TTL_MS : LISTING_CACHE_TTL_MS;
  if (Date.now() - entry.at > ttl) {
    approvedCache.delete(key);
    return null;
  }
  return entry.data as T[];
}

/** Drops cached catalog data, optionally only the kind an approval touched. */
export function invalidateApprovedCache(kind?: 'store' | 'product' | 'service'): void {
  if (!kind) {
    approvedCache.clear();
    return;
  }
  approvedCache.delete(kind === 'store' ? 'stores' : `listings:${kind}`);
}

/** Warms the catalog cache at boot so the first shopper request is not the slow one. */
export async function warmApprovedCache(seams?: SubmissionSeams): Promise<void> {
  if (!seams?.store && !isSupabaseConfigured()) return;
  await Promise.all([
    approvedStores(seams),
    approvedListings('product', seams),
    approvedListings('service', seams),
  ]).catch(() => {});
}

/** Every approved listing of one kind, newest first — these are live catalog items. */
export async function approvedListings<T extends Product | BlueCollarService>(
  kind: 'product' | 'service',
  seams?: SubmissionSeams,
): Promise<T[]> {
  if (!seams?.store && !isSupabaseConfigured()) return [];

  const key = `listings:${kind}`;
  const hit = cached<T>(key);
  if (hit) return hit;

  try {
    const { data, error } = await storeFor(seams).listApproved(kind);
    if (error) {
      console.error(`[listings] could not load approved ${kind}s:`, error);
      return [];
    }
    const list = (data || [])
      .filter((row) => row.payload && typeof row.payload === 'object')
      .map((row) => ({ ...(row.payload as T), listedAt: row.reviewed_at || row.created_at }));
    approvedCache.set(key, { at: Date.now(), data: list });
    return list;
  } catch (error) {
    console.error(`[listings] could not load approved ${kind}s:`, error);
    return [];
  }
}

/** Approved store applications with their owners, read fresh; a failure throws. */
export async function approvedStoreRows(seams?: SubmissionSeams): Promise<SubmissionRow[]> {
  const { data, error } = await storeFor(seams).listApproved('store');
  if (error) throw new Error(`Could not load approved stores: ${error}`);
  return data || [];
}

/** Every approved submission, newest first — these are live stores. */
export async function approvedStores(seams?: SubmissionSeams): Promise<VendorStore[]> {
  if (!seams?.store && !isSupabaseConfigured()) return [];

  const hit = cached<VendorStore>('stores');
  if (hit) return hit;

  try {
    const { data, error } = await storeFor(seams).listApproved('store');
    if (error) {
      console.error('[stores] could not load approved submissions:', error);
      return [];
    }
    const list = (data || []).map((row) => submissionToStore(row));
    approvedCache.set('stores', { at: Date.now(), data: list });
    return list;
  } catch (error) {
    console.error('[stores] could not load approved submissions:', error);
    return [];
  }
}
