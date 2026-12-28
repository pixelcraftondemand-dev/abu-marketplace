import { claimJob, finishJob, sendLedger } from './jobRuns.js';
import { createScheduler, type SchedulerJobs } from './scheduler.js';
import { anbarrReminderDays, jobOn, lowStockBelow, stuckDeliveryHours } from './jobSettings.js';
import { remindUnlinkedSellers, type UnlinkedSeller } from './anbarrLinkReminders.js';
import { checkStuckDeliveries, stuckParcelAlert, type StuckParcel } from './stuckDeliveries.js';
import { remindLowStock, type StockItem } from './lowStock.js';
import { nudgeSeller } from './sellerNudges.js';
import { createNotification } from './notifications.js';
import { sellersByIds } from './sellers.js';
import { sendAnbarrLinkReminder, sendLowStock, sendStuckDeliveries } from './mailer.js';
import { adminEmails } from './storeSubmissions.js';
import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';
import type { AnbarrRequirementSettings } from './anbarrRequirement.js';
import type { NewAlert } from './ops.js';

/**
 * ABU's scheduled work, in three blocks:
 *
 * - every 5 minutes: the order sweep (payments, refunds, releases, unpaid orders, pack nudges);
 * - hourly: the stuck delivery check;
 * - daily, after ABU_DAILY_JOBS_HOUR (6 AM unless set): the operations check-in, empty store
 *   reminders, Anbarr Pay link reminders and low stock nudges.
 *
 * Supabase calls GET /api/cron/orders every 5 minutes (supabase/cron/orders_every_5_minutes.sql),
 * and each call runs whichever blocks are due. Vercel's daily cron still calls /api/cron/dealguard
 * at 6 AM as a backup. Each block is claimed in the database before it runs, so two callers at the
 * same moment never run the same block twice. See docs/BACKGROUND_JOBS.md.
 */

/** The scheduler with its claims kept in the database. */
export function databaseScheduler(jobs: SchedulerJobs) {
  return createScheduler({ ...jobs, claim: claimJob, finish: finishJob });
}

// ---------------------------------------------------------------------------------------------
// The jobs themselves, reading ABU's database.

interface SellerRow {
  kind: string;
  status: string;
  created_store_id: string | null;
  owner_id: string | null;
  owner_email: string | null;
  owner_name: string | null;
  name: string;
  payload?: Record<string, unknown> | null;
}

async function allPages<T>(query: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data || []) as T[]));
    if (((data || []) as T[]).length < 1000) return rows;
  }
}

/** Owners of a live store or listing whose Anbarr Pay link is not approved. */
async function unlinkedSellers(approvedOwnerIds: () => Promise<Set<string> | string[]>): Promise<UnlinkedSeller[]> {
  const approved = new Set(await approvedOwnerIds());
  const rows = await allPages<SellerRow>((from, to) =>
    supabaseAdmin
      .from('store_submissions')
      .select('kind, status, created_store_id, owner_id, owner_email, owner_name, name')
      .in('kind', ['store', 'product'])
      .eq('status', 'approved')
      .order('id')
      .range(from, to),
  );
  const owners = new Map<string, UnlinkedSeller>();
  for (const row of rows) {
    if (!row.owner_id || approved.has(row.owner_id)) continue;
    const owner = owners.get(row.owner_id) ?? {
      ownerId: row.owner_id,
      email: (row.owner_email || '').trim().toLowerCase(),
      ownerName: row.owner_name || '',
      sellerNames: [],
    };
    if (!owner.email && row.owner_email) owner.email = row.owner_email.trim().toLowerCase();
    if (row.name && !owner.sellerNames.includes(row.name) && owner.sellerNames.length < 5) owner.sellerNames.push(row.name);
    owners.set(row.owner_id, owner);
  }
  return [...owners.values()];
}

/** Parcels handed to a rider before `beforeIso` and still not delivered. */
async function stuckParcels(beforeIso: string): Promise<StuckParcel[]> {
  const rows = await allPages<{
    id: string;
    tracking_number: string;
    dispatched_at: string;
    rider_name: string | null;
    rider_phone: string | null;
    order_status: string;
  }>((from, to) =>
    supabaseAdmin
      .from('orders')
      .select('id, tracking_number, dispatched_at, rider_name, rider_phone, order_status')
      .in('order_status', ['in_transit', 'handed_to_rider'])
      .is('delivered_at', null)
      .not('dispatched_at', 'is', null)
      .lt('dispatched_at', beforeIso)
      .order('dispatched_at')
      .range(from, to),
  );
  return rows.map((row) => ({
    orderId: row.id,
    trackingNumber: row.tracking_number,
    dispatchedAt: row.dispatched_at,
    riderName: row.rider_name,
    riderPhone: row.rider_phone,
    orderStatus: row.order_status,
  }));
}

/** Every item on sale with a stock count, and who sells it. */
async function stockItems(): Promise<StockItem[]> {
  const products = await allPages<{ id: string; title: string; stock_count: number; store_id: string | null }>((from, to) =>
    supabaseAdmin
      .from('products')
      .select('id, title, stock_count, store_id')
      .eq('is_active', true)
      .not('store_id', 'is', null)
      .order('id')
      .range(from, to),
  );
  const sellers = await sellersByIds(products.map((product) => product.store_id!).filter(Boolean));
  const items: StockItem[] = [];
  for (const product of products) {
    const seller = sellers.get(product.store_id!);
    if (!seller) continue;
    items.push({
      productId: product.id,
      title: product.title,
      stock: Number(product.stock_count),
      ownerId: seller.ownerId,
      ownerEmail: seller.email,
      ownerName: seller.ownerName,
    });
  }

  // A person who listed one item keeps its stock on the listing itself.
  const listings = await allPages<SellerRow>((from, to) =>
    supabaseAdmin
      .from('store_submissions')
      .select('kind, status, created_store_id, owner_id, owner_email, owner_name, name, payload')
      .eq('kind', 'product')
      .eq('status', 'approved')
      .not('created_store_id', 'is', null)
      .order('id')
      .range(from, to),
  );
  for (const row of listings) {
    const stock = row.payload?.stockCount;
    if (!row.owner_id || typeof stock !== 'number') continue;
    items.push({
      productId: row.created_store_id!,
      title: row.name,
      stock,
      ownerId: row.owner_id,
      ownerEmail: (row.owner_email || '').trim().toLowerCase(),
      ownerName: row.owner_name || '',
    });
  }
  return items;
}

const saveNotice = (entityType: string, entityId?: string, link = '/') => async (ownerId: string, title: string, body: string) =>
  Boolean(await createNotification(ownerId, 'system', title, body, { link, entityType, entityId }));

/** Daily: reminds sellers with no approved Anbarr Pay link before Feb 1 (ANBARR_LINK_REMINDERS=off turns it off). */
export async function runAnbarrLinkReminders(
  settings: AnbarrRequirementSettings,
  approvedOwnerIds: () => Promise<Set<string> | string[]>,
): Promise<unknown> {
  if (!jobOn('ANBARR_LINK_REMINDERS')) return { skipped: 'turned off' };
  if (!isSupabaseConfigured()) return { skipped: 'no database' };
  const deadline = settings.graceUntil === null ? '' : new Date(settings.graceUntil).toISOString().slice(0, 10);
  return remindUnlinkedSellers({
    enabled: settings.enabled,
    graceUntil: settings.graceUntil,
    days: anbarrReminderDays(),
    unlinkedSellers: () => unlinkedSellers(approvedOwnerIds),
    ledger: sendLedger,
    notify: saveNotice('anbarr_link_reminder', deadline),
    sendEmail: sendAnbarrLinkReminder,
    nudge: nudgeSeller,
  });
}

/** Hourly: flags parcels with a rider for too long (STUCK_DELIVERY_CHECK=off turns it off). */
export async function runStuckDeliveryCheck(report: (alert: NewAlert) => Promise<unknown>): Promise<unknown> {
  if (!jobOn('STUCK_DELIVERY_CHECK')) return { skipped: 'turned off' };
  if (!isSupabaseConfigured()) return { skipped: 'no database' };
  const hours = stuckDeliveryHours();
  return checkStuckDeliveries({
    hours,
    parcels: stuckParcels,
    ledger: sendLedger,
    raise: (parcel, hoursWithRider) => report(stuckParcelAlert(parcel, hoursWithRider)),
    emailAdmins: (parcels) =>
      Promise.all(
        adminEmails().map((to) =>
          sendStuckDeliveries({
            to,
            parcels: parcels.map((parcel) => ({
              trackingNumber: parcel.trackingNumber,
              hoursWithRider: parcel.hoursWithRider,
              riderName: parcel.riderName,
              riderPhone: parcel.riderPhone,
            })),
          }),
        ),
      ),
  });
}

/** Daily: tells sellers about items running low or sold out (LOW_STOCK_REMINDERS=off turns it off). */
export async function runLowStockReminders(): Promise<unknown> {
  if (!jobOn('LOW_STOCK_REMINDERS')) return { skipped: 'turned off' };
  if (!isSupabaseConfigured()) return { skipped: 'no database' };
  return remindLowStock({
    below: lowStockBelow(),
    items: stockItems,
    ledger: sendLedger,
    notify: saveNotice('low_stock'),
    sendEmail: sendLowStock,
    nudge: nudgeSeller,
  });
}
