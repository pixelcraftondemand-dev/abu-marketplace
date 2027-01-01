import { TAKEN_DOWN_BY_OWNER } from './listingManager.js';
import { sendStoreDeleted } from './mailer.js';
import { approvedStoreForOwner } from './merchant.js';
import { earningIdsForOwner } from './sellers.js';
import { MIN_WITHDRAWAL_SLE, defaultWalletStore, walletSummary } from './sellerWallet.js';
import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';
import type { StoreDeletionBlocker } from '../src/lib/storeDeletion.js';

/**
 * A store owner deleting their own store.
 *
 * What goes: the store page, every product, and the logo, description and payout details. What
 * stays is the store's record, marked as taken down like a single listing its owner removed. Past
 * sales are filed under it: with it gone, the wallet would still count what the owner has taken
 * out but no longer what the store earned, and their next store's sales would pay that back.
 * It also keeps the seller reachable when a buyer reports an old order.
 *
 * Nothing may be left unfinished: see the blockers, which src/lib/storeDeletion.ts words for the
 * owner.
 */

/** A problem the owner can read and act on. */
export class StoreDeletionError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'StoreDeletionError';
  }
}

export interface StoreDeletionResult {
  storeName: string;
  productsRemoved: number;
  /** Whether the confirmation reached the owner's inbox. */
  emailed: boolean;
}

type OwnStore = NonNullable<Awaited<ReturnType<typeof approvedStoreForOwner>>>;

/** Order lines the seller still has to hand over. */
const OPEN_LINE_STATUSES = ['placed', 'packed', 'dispatched'];

function rows<T>(step: string, result: { data: unknown; error: { message: string } | null }): T[] {
  if (result.error) throw new Error(`Could not ${step}: ${result.error.message}`);
  return (result.data ?? []) as T[];
}

async function ownStore(ownerId: string): Promise<{ store: OwnStore; storeId: string }> {
  if (!isSupabaseConfigured()) throw new StoreDeletionError(503, 'Stores cannot be changed just now. Please try again.');
  const store = await approvedStoreForOwner(ownerId);
  if (!store) throw new StoreDeletionError(404, 'You do not have a live store to delete');
  // The first stores were approved before their id was written on the application.
  return { store, storeId: store.created_store_id || `store-${store.id.slice(0, 8)}` };
}

async function salesInProgress(storeId: string): Promise<number> {
  const lines = rows<{ order_id: string }>(
    'check your open orders',
    await supabaseAdmin.from('order_items').select('order_id').eq('store_id', storeId).in('fulfillment_status', OPEN_LINE_STATUSES),
  );
  return new Set(lines.map((line) => line.order_id)).size;
}

async function openReports(storeId: string): Promise<number> {
  const reports = rows<{ order_id: string }>(
    'check reported orders',
    await supabaseAdmin.from('disputes').select('order_id').eq('status', 'open'),
  );
  if (reports.length === 0) return 0;
  const lines = rows<{ order_id: string }>(
    'check reported orders',
    await supabaseAdmin
      .from('order_items')
      .select('order_id')
      .eq('store_id', storeId)
      .in('order_id', [...new Set(reports.map((report) => report.order_id))]),
  );
  return new Set(lines.map((line) => line.order_id)).size;
}

/**
 * Money the owner should have in hand first: what they can take out, what is on its way to them,
 * and what DealGuard holds for this store. Less than the smallest withdrawal cannot be taken out,
 * so it does not keep the store open; it stays in the wallet's record.
 */
async function moneyToTakeOut(ownerId: string, storeId: string): Promise<boolean> {
  const wallet = defaultWalletStore();
  const [summary, held] = await Promise.all([
    walletSummary(wallet, ownerId, await earningIdsForOwner(ownerId)),
    wallet.heldAmount([storeId]),
  ]);
  return summary.availableSLE >= MIN_WITHDRAWAL_SLE || summary.pendingSLE > 0 || summary.sendingSLE > 0 || held > 0;
}

async function blockersFor(ownerId: string, storeId: string): Promise<StoreDeletionBlocker[]> {
  const [sales, reports, money] = await Promise.all([
    salesInProgress(storeId),
    openReports(storeId),
    moneyToTakeOut(ownerId, storeId),
  ]);
  const blockers: StoreDeletionBlocker[] = [];
  if (sales > 0) blockers.push({ code: 'SALE_IN_PROGRESS', count: sales });
  if (reports > 0) blockers.push({ code: 'REPORT_OPEN', count: reports });
  if (money) blockers.push({ code: 'MONEY_IN_WALLET', count: 1 });
  return blockers;
}

/** Everything that has to be finished before this owner's store can be deleted. Empty means go ahead. */
export async function findStoreDeletionBlockers(ownerId: string): Promise<StoreDeletionBlocker[]> {
  const { storeId } = await ownStore(ownerId);
  return blockersFor(ownerId, storeId);
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Deletes the owner's live store, or returns what has to be finished first. The typed name is the
 * confirmation. The store's record is closed last, so if a step fails the owner can try again.
 */
export async function deleteStore(
  ownerId: string,
  confirmation: string,
  tellOwner: typeof sendStoreDeleted = sendStoreDeleted,
): Promise<({ ok: true } & StoreDeletionResult) | { ok: false; blockers: StoreDeletionBlocker[] }> {
  const { store, storeId } = await ownStore(ownerId);
  const blockers = await blockersFor(ownerId, storeId);
  if (blockers.length > 0) return { ok: false, blockers };
  if (!sameName(String(confirmation || ''), store.name)) {
    throw new StoreDeletionError(400, `Type "${store.name}" exactly to confirm deletion`);
  }

  // Off sale first, then a second look: an order may have come in since the check above.
  const offSale = (isActive: boolean) => ({ is_active: isActive, updated_at: new Date().toISOString() });
  const hidden = rows<{ id: string }>(
    'take your products off sale',
    await supabaseAdmin.from('products').update(offSale(false)).eq('store_id', storeId).eq('is_active', true).select('id'),
  ).map((product) => product.id);
  const late = await salesInProgress(storeId);
  if (late > 0) {
    if (hidden.length > 0) {
      rows('put your products back on sale', await supabaseAdmin.from('products').update(offSale(true)).in('id', hidden).select('id'));
    }
    return { ok: false, blockers: [{ code: 'SALE_IN_PROGRESS', count: late }] };
  }

  // Products reference vendor_stores, so the catalog goes before the mirror row.
  const removed = rows<{ id: string }>(
    'remove your products',
    await supabaseAdmin.from('products').delete().eq('store_id', storeId).select('id'),
  );
  const { error: mirrorError } = await supabaseAdmin.from('vendor_stores').delete().eq('id', storeId);
  if (mirrorError) console.error('[merchant] could not remove the store mirror:', mirrorError.message);

  const now = new Date().toISOString();
  rows(
    'delete your store',
    await supabaseAdmin
      .from('store_submissions')
      .update({
        status: 'rejected',
        review_note: TAKEN_DOWN_BY_OWNER,
        reviewed_by: ownerId,
        reviewed_at: now,
        updated_at: now,
        created_store_id: storeId,
        tagline: null,
        description: null,
        logo: null,
        payout_provider: null,
        payout_phone: null,
      })
      .eq('id', store.id)
      .eq('owner_id', ownerId)
      .eq('status', 'approved')
      .select('id'),
  );

  // The store is gone whatever happens to the email.
  const mail = await tellOwner({
    to: store.owner_email,
    ownerName: store.owner_name,
    storeName: store.name,
    productsRemoved: removed.length,
  }).catch((error) => {
    console.error('[merchant] could not confirm a store deletion by email:', error instanceof Error ? error.message : error);
    return null;
  });
  return { ok: true, storeName: store.name, productsRemoved: removed.length, emailed: mail?.status === 'sent' };
}
