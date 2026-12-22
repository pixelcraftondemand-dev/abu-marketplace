import { createNotification } from './notifications.js';
import { sanitizeImageAsset, sanitizeLongText, sanitizeText } from './security.js';
import { invalidateApprovedCache } from './storeSubmissions.js';
import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';
import { categorizeProduct } from '../src/lib/autoCategory.js';
import { MIN_CALLOUT_FEE, MIN_DESCRIPTION, internationalPhone } from '../src/lib/serviceForms.js';
import { countryInfo, isValidMobileNumber, toCountryCode } from '../src/lib/westAfrica.js';

/**
 * Changing something that is already on ABU, or taking it down: a single item, an artisan's
 * service, or (for ABU staff) a store's product. A store keeps its own products in its dashboard.
 *
 * An owner changes what moves from day to day: the price, the stock, the description, whether
 * they are taking jobs. The title and photo are what ABU approved, so only staff change those.
 */

export interface ListingEditor {
  id: string;
  isAdmin: boolean;
}

export class ListingError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ListingError';
  }
}

interface ListingRow {
  id: string;
  kind: 'product' | 'service';
  owner_id: string | null;
  name: string;
  payload: Record<string, unknown> | null;
}

const NOT_FOUND = 'This listing is not on ABU any more.';

/** The live single item or service with this id, when this person may change it. */
async function findListing(id: string, editor: ListingEditor): Promise<ListingRow | null> {
  if (!isSupabaseConfigured()) throw new ListingError(503, 'Listings cannot be changed just now.');
  const { data, error } = await supabaseAdmin
    .from('store_submissions')
    .select('id, kind, owner_id, name, payload')
    .in('kind', ['product', 'service'])
    .eq('status', 'approved')
    .eq('created_store_id', id)
    .limit(1);
  if (error) throw new Error(`Could not load the listing: ${error.message}`);
  const row = (data as ListingRow[] | null)?.[0];
  return row && (editor.isAdmin || row.owner_id === editor.id) ? row : null;
}

const given = (value: unknown) => value !== undefined && value !== null && value !== '';

/** Reads the fields that were sent, and says in words what is wrong with them. */
export function readListingPatch(
  kind: 'product' | 'service',
  body: Record<string, unknown>,
  current: Record<string, unknown>,
  isAdmin: boolean,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if (isAdmin && given(body.title)) {
    const title = sanitizeText(body.title, 200);
    if (!title) throw new ListingError(400, 'Enter a title.');
    patch.title = title;
  }
  if (body.description !== undefined) {
    const description = sanitizeLongText(body.description, 2000);
    if (kind === 'service' && description.length < MIN_DESCRIPTION) {
      throw new ListingError(400, 'Describe the work you do in a sentence or two.');
    }
    patch.description = description;
  }

  if (kind === 'service') {
    if (body.calloutFeeSLE !== undefined) {
      const fee = Math.round(Number(body.calloutFeeSLE) * 100) / 100;
      if (!Number.isFinite(fee) || fee < MIN_CALLOUT_FEE) throw new ListingError(400, `Enter a fee of at least ${MIN_CALLOUT_FEE}.`);
      patch.calloutFeeSLE = fee;
    }
    if (typeof body.isAvailableNow === 'boolean') patch.isAvailableNow = body.isAvailableNow;
    if (given(body.phone)) {
      const country = toCountryCode(current.country);
      const phone = sanitizeText(body.phone, 40);
      if (!isValidMobileNumber(phone, country)) {
        throw new ListingError(400, `Enter a mobile number like ${countryInfo(country).phoneExample}.`);
      }
      patch.phone = patch.whatsapp = internationalPhone(phone, country);
    }
    return patch;
  }

  if (body.priceSLE !== undefined) {
    const price = Math.round(Number(body.priceSLE) * 100) / 100;
    if (!Number.isFinite(price) || price <= 0) throw new ListingError(400, 'Enter a price greater than zero.');
    patch.priceSLE = patch.originalPriceSLE = price;
  }
  if (body.stockCount !== undefined) {
    const stock = Number(body.stockCount);
    if (!Number.isInteger(stock) || stock < 0 || stock > 1_000_000) {
      throw new ListingError(400, 'Enter how many you have, as a whole number.');
    }
    patch.stockCount = stock;
  }
  if (isAdmin && given(body.image)) {
    const image = sanitizeImageAsset(body.image, '');
    if (!image) throw new ListingError(400, 'Use a picture address that starts with https://');
    patch.image = image;
  }
  if (isAdmin && given(body.category)) {
    patch.category = categorizeProduct({
      category: sanitizeText(body.category, 80),
      title: String(patch.title ?? current.title ?? ''),
      description: String(patch.description ?? current.description ?? ''),
    });
  }
  return patch;
}

/** Saves the change and answers with the fields as they now stand. */
export async function editListing(
  id: string,
  body: Record<string, unknown>,
  editor: ListingEditor,
): Promise<Record<string, unknown>> {
  const row = await findListing(id, editor);
  if (row) {
    const patch = readListingPatch(row.kind, body, row.payload ?? {}, editor.isAdmin);
    if (!Object.keys(patch).length) throw new ListingError(400, 'There is nothing to change.');
    // Merged in the database, so a sale taking stock in the same moment is not undone.
    const { data, error } = await supabaseAdmin.rpc('edit_listing', { p_submission_id: row.id, p_patch: patch });
    if (error) throw new Error(`Could not save the listing: ${error.message}`);
    if (!data) throw new ListingError(404, NOT_FOUND);
    invalidateApprovedCache(row.kind);
    return { id, ...patch };
  }

  if (!editor.isAdmin) throw new ListingError(404, NOT_FOUND);
  const { data: product, error: readError } = await supabaseAdmin
    .from('products')
    .select('id, title, description')
    .eq('id', id)
    .maybeSingle();
  if (readError) throw new Error(`Could not load the product: ${readError.message}`);
  if (!product) throw new ListingError(404, NOT_FOUND);
  const patch = readListingPatch('product', body, product, true);
  if (!Object.keys(patch).length) throw new ListingError(400, 'There is nothing to change.');
  const columns: Record<string, unknown> = { updated_at: new Date().toISOString() };
  const COLUMN: Record<string, string> = {
    title: 'title',
    description: 'description',
    category: 'category',
    image: 'image_url',
    priceSLE: 'price_sle',
    originalPriceSLE: 'original_price_sle',
    stockCount: 'stock_count',
  };
  for (const [field, value] of Object.entries(patch)) columns[COLUMN[field]] = value;
  const { error } = await supabaseAdmin.from('products').update(columns).eq('id', id);
  if (error) throw new Error(`Could not save the product: ${error.message}`);
  return { id, ...patch };
}

/**
 * Takes a listing off ABU. Orders and jobs already under way carry on, and what they earned stays
 * in the seller's wallet. When ABU does it, the seller is told why.
 */
export async function takeDownListing(id: string, editor: ListingEditor, reason = ''): Promise<{ title: string }> {
  const why = sanitizeText(reason, 300);
  const row = await findListing(id, editor);
  if (row) {
    const byOwner = row.owner_id === editor.id;
    const now = new Date().toISOString();
    const { data, error } = await supabaseAdmin
      .from('store_submissions')
      .update({
        status: 'rejected',
        review_note: byOwner ? TAKEN_DOWN_BY_OWNER : why || 'ABU took this listing down.',
        reviewed_by: editor.id,
        reviewed_at: now,
        updated_at: now,
      })
      .eq('id', row.id)
      .eq('status', 'approved')
      .select('id');
    if (error) throw new Error(`Could not take the listing down: ${error.message}`);
    if (!data?.length) throw new ListingError(404, NOT_FOUND);
    invalidateApprovedCache(row.kind);
    if (!byOwner) await tellOwner(row.owner_id, row.name, why);
    return { title: row.name };
  }

  if (!editor.isAdmin) throw new ListingError(404, NOT_FOUND);
  const { data, error } = await supabaseAdmin
    .from('products')
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('title, seller_id');
  if (error) throw new Error(`Could not take the product off sale: ${error.message}`);
  const product = data?.[0] as { title: string; seller_id: string | null } | undefined;
  if (!product) throw new ListingError(404, NOT_FOUND);
  await tellOwner(product.seller_id, product.title, why);
  return { title: product.title };
}

/** The note kept on a listing its owner removed, so the shop does not show it as turned down by ABU. */
export const TAKEN_DOWN_BY_OWNER = 'Taken down by you.';

async function tellOwner(ownerId: string | null, title: string, reason: string): Promise<void> {
  if (!ownerId) return;
  await createNotification(
    ownerId,
    'system',
    'ABU took one of your listings down',
    `"${title}" is no longer on ABU.${reason ? ` ${reason}` : ''} Contact support if you have a question.`,
  ).catch((err) => console.error('[listings] could not tell the seller:', err instanceof Error ? err.message : err));
}
