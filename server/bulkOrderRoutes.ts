/**
 * Seller routes for processing many orders at once (server/bulkOrders.ts has the rules).
 *
 *   GET  /api/merchant/orders/manage       the seller's orders, filtered and paged
 *   POST /api/merchant/orders/bulk-status  pack or send out up to 100 orders per call
 */
import type { Express, Request, Response } from 'express';
import {
  ALL_MATCHING_MAX,
  BULK_ACTIONS,
  isBulkAction,
  matchesFilter,
  groupOrderLines,
  parseOrderListFilter,
  parsePaging,
  readBulkOrderIds,
  runBulkAdvance,
  viewCounts,
  type BulkAction,
  type BulkOrderRow,
  type SellerOrderLine,
} from './bulkOrders.js';
import type { FulfillmentStatus } from './fulfillment.js';
import { paymentGate } from './merchant.js';
import { rateLimit, sanitizePhone, sanitizeText } from './security.js';
import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';

type Rider = { name: string; phone: string };

export interface BulkOrderRouteDeps {
  /** The signed-in seller and the store ids they own, or null once the request is answered. */
  requireSeller: (req: Request, res: Response) => Promise<{ actor: { id: string }; sellerIds: string[] } | null>;
  /** The single-order step, with all of its checks. */
  advance: (
    sellerIds: string[],
    orderId: string,
    status: FulfillmentStatus,
    rider: Rider | undefined,
    actor: { id: string },
  ) => Promise<{ changed: boolean }>;
  /** Tells the buyer, exactly as a single update does. */
  announce: (orderId: string, status: BulkAction, rider: Rider | undefined) => Promise<void>;
  /** The delivery place's name for an order's destination id. */
  placeName: (destinationId: string) => string;
}

/** Lines per database page, and the most pages one list may read. */
const LINE_PAGE = 1000;
const MAX_LINE_PAGES = 20;

/** Every line this seller sold in the date range, newest first, with its order. */
async function loadSellerLines(sellerIds: string[], from?: string, to?: string): Promise<SellerOrderLine[]> {
  const lines: SellerOrderLine[] = [];
  for (let page = 0; page < MAX_LINE_PAGES; page += 1) {
    let query = supabaseAdmin
      .from('order_items')
      .select(
        'order_id, title, quantity, unit_price_sle, created_at, fulfillment_status, orders!inner(id, tracking_number, order_status, recipient_name, phone, street_address, landmark, destination_id, payment_method, payment_status, escrow_status, rider_name, rider_phone)',
      )
      .in('store_id', sellerIds);
    if (from) query = query.gte('created_at', from);
    if (to) query = query.lte('created_at', to);
    const { data, error } = await query
      .order('created_at', { ascending: false })
      .order('order_id', { ascending: true })
      .range(page * LINE_PAGE, page * LINE_PAGE + LINE_PAGE - 1);
    if (error) throw new Error(`Could not load your orders: ${error.message}`);
    const rows = (data || []) as unknown as SellerOrderLine[];
    lines.push(...rows);
    if (rows.length < LINE_PAGE) break;
  }
  return lines;
}

export function installBulkOrderRoutes(app: Express, deps: BulkOrderRouteDeps): void {
  const withPlace = (row: BulkOrderRow) => ({ ...row, destinationName: deps.placeName(row.destinationId) });

  app.get('/api/merchant/orders/manage', async (req: Request, res: Response) => {
    if (!rateLimit(req, res, 'merchant-orders-list', 240, 10 * 60 * 1000)) return;
    try {
      const seller = await deps.requireSeller(req, res);
      if (!seller) return;
      const filter = parseOrderListFilter(req.query as Record<string, unknown>);
      const asOf = new Date().toISOString();
      if (!isSupabaseConfigured() || !seller.sellerIds.length) {
        return res.json({
          success: true,
          data: { rows: [], total: 0, page: 1, pageSize: 50, counts: viewCounts([], filter), asOf, truncated: false },
        });
      }

      const upTo = [filter.to, filter.before].filter(Boolean).sort()[0];
      const lines = await loadSellerLines(seller.sellerIds, filter.from, upTo);
      const all = groupOrderLines(lines, (order) => Boolean(paymentGate(order)));
      const matching = all.filter((row) => matchesFilter(row, filter));
      const counts = viewCounts(all, filter);

      // "Select all that match", an export or the packing slips: every matching order at once.
      if (req.query.all === '1') {
        return res.json({
          success: true,
          data: {
            rows: matching.slice(0, ALL_MATCHING_MAX).map(withPlace),
            total: matching.length,
            page: 1,
            pageSize: ALL_MATCHING_MAX,
            counts,
            asOf,
            truncated: matching.length > ALL_MATCHING_MAX,
          },
        });
      }

      const { page, pageSize } = parsePaging(req.query as Record<string, unknown>);
      const start = (page - 1) * pageSize;
      res.json({
        success: true,
        data: {
          rows: matching.slice(start, start + pageSize).map(withPlace),
          total: matching.length,
          page,
          pageSize,
          counts,
          asOf,
          truncated: false,
        },
      });
    } catch (err) {
      console.error('[merchant] order list failed:', err);
      res.status(503).json({ success: false, error: 'Could not load your orders just now. Please try again.' });
    }
  });

  app.post('/api/merchant/orders/bulk-status', async (req: Request, res: Response) => {
    // One call carries up to 100 orders, so a full day's packing fits well inside this.
    if (!rateLimit(req, res, 'merchant-bulk', 120, 10 * 60 * 1000)) return;
    try {
      const seller = await deps.requireSeller(req, res);
      if (!seller) return;
      if (!isSupabaseConfigured()) {
        return res.status(503).json({ success: false, error: 'Orders are unavailable right now. Please try again shortly.' });
      }

      const status = req.body?.status;
      if (status === 'delivered') {
        // DealGuard releases the buyer's money on delivery, so each one is confirmed on its own.
        return res.status(400).json({
          success: false,
          error: 'Orders are marked delivered one at a time, with the buyer’s delivery key',
        });
      }
      if (!isBulkAction(status)) {
        return res.status(400).json({ success: false, error: `Orders can be marked ${BULK_ACTIONS.join(' or ')} in bulk` });
      }

      const { ids, error } = readBulkOrderIds(req.body?.orderIds);
      if (error) return res.status(400).json({ success: false, error });

      const riderName = status === 'dispatched' ? sanitizeText(req.body?.riderName, 120) : '';
      const riderPhone = status === 'dispatched' ? sanitizePhone(req.body?.riderPhone) : '';
      if (Boolean(riderName) !== Boolean(riderPhone)) {
        return res.status(400).json({ success: false, error: 'Add both the courier’s name and phone number, or leave both empty' });
      }
      const rider = riderName && riderPhone ? { name: riderName, phone: riderPhone } : undefined;

      const summary = await runBulkAdvance({
        orderIds: ids,
        advance: (orderId) => deps.advance(seller.sellerIds, orderId, status, rider, { id: seller.actor.id }),
        announce: (orderId) => deps.announce(orderId, status, rider),
      });
      console.info(
        `[merchant] bulk ${status} by ${seller.actor.id}: ${summary.updated} updated, ${summary.unchanged} unchanged, ${summary.skipped} skipped`,
      );
      res.json({ success: true, data: summary });
    } catch (err) {
      console.error('[merchant] bulk status update failed:', err);
      res.status(500).json({ success: false, error: 'Could not update the orders. Please try again.' });
    }
  });
}
