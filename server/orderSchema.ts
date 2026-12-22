/**
 * Startup check: the order lifecycle reads and writes a fixed set of columns, and a
 * deployment that applies the code without the matching `supabase/migrations` fails at
 * checkout or when a buyer rates a delivery. Probing the live schema at boot turns that
 * silent mismatch into a named warning, and fails production boot in strict mode.
 */

import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';

/** Columns `orders` inserts, reads back and updates (see server/orders.ts, server/merchant.ts). */
export const REQUIRED_ORDER_COLUMNS = [
  'id',
  'tracking_number',
  'buyer_id',
  'buyer_email',
  'recipient_name',
  'phone',
  'destination_id',
  'street_address',
  'landmark',
  'payment_method',
  'payment_status',
  'order_status',
  'subtotal_sle',
  'delivery_fee_sle',
  'total_sle',
  'created_at',
  'rider_name',
  'rider_phone',
  'dispatched_at',
  'delivered_at',
  'delivery_confirmed_by',
  'delivery_confirmed_at',
  'kind',
  'refund_due',
] as const;

/** Columns the buyer-rating API upserts and the storefront rating feed reads. */
export const REQUIRED_ORDER_REVIEW_COLUMNS = [
  'order_id',
  'store_id',
  'buyer_id',
  'rating',
  'comment',
  'created_at',
] as const;

/** Columns `order_items` inserts and the merchant dashboard reads. */
export const REQUIRED_ORDER_ITEM_COLUMNS = [
  'order_id',
  'product_id',
  'store_id',
  'title',
  'quantity',
  'unit_price_sle',
  'fulfillment_status',
  'created_at',
] as const;

/** `missing` means PostgREST rejected the column; `unavailable` means we could not tell. */
export type ProbeOutcome = 'ok' | 'missing' | 'unavailable';

export type ColumnProbe = (table: string, columns: string[]) => Promise<ProbeOutcome>;

export interface MissingColumns {
  table: string;
  columns: string[];
}

export interface OrderSchemaReport {
  missing: MissingColumns[];
  /** True when a probe failed for a reason other than a missing column. */
  unverified: boolean;
}

const TABLES: Array<{ table: string; columns: readonly string[] }> = [
  { table: 'orders', columns: REQUIRED_ORDER_COLUMNS },
  { table: 'order_items', columns: REQUIRED_ORDER_ITEM_COLUMNS },
  { table: 'order_reviews', columns: REQUIRED_ORDER_REVIEW_COLUMNS },
];

/**
 * One request per table when everything exists. PostgREST reports an unknown column as a
 * 400 without naming it, so on failure each column is probed to produce a useful message.
 */
const probeColumns: ColumnProbe = async (table, columns) => {
  const { error, status } = await supabaseAdmin
    .from(table)
    .select(columns.join(','), { head: true, count: 'exact' });
  if (!error) return 'ok';
  return status === 400 ? 'missing' : 'unavailable';
};

/** Compares the required columns with the live schema. Never throws on a probe failure. */
export async function findMissingOrderColumns(
  probe: ColumnProbe = probeColumns,
): Promise<OrderSchemaReport> {
  const missing: MissingColumns[] = [];

  for (const { table, columns } of TABLES) {
    const outcome = await probe(table, [...columns]);
    if (outcome === 'ok') continue;
    if (outcome === 'unavailable') return { missing, unverified: true };

    const absent: string[] = [];
    for (const column of columns) {
      const single = await probe(table, [column]);
      if (single === 'unavailable') return { missing, unverified: true };
      if (single === 'missing') absent.push(column);
    }
    if (absent.length > 0) missing.push({ table, columns: absent });
  }

  return { missing, unverified: false };
}

/** What `/api/health` reports about the order schema. `disabled` means no database is
 * configured (local runs); `unverified` means the probe could not answer. */
export type OrderSchemaStatus = 'ok' | 'drift' | 'unverified' | 'disabled';

export interface OrderSchemaHealth {
  status: OrderSchemaStatus;
  missing: MissingColumns[];
}

/** Turns a probe report into the health status without hiding missing columns. */
export function summarizeOrderSchema(report: OrderSchemaReport): OrderSchemaHealth {
  if (report.unverified) return { status: 'unverified', missing: [] };
  if (report.missing.length > 0) return { status: 'drift', missing: report.missing };
  return { status: 'ok', missing: [] };
}

let lastOrderSchemaHealth: OrderSchemaHealth | null = null;

/**
 * Production policy: confirmed missing columns make the boot fail instead of serving
 * checkout or rating code that cannot write. Non-production runs and unverified probes
 * keep the existing warning-only behavior.
 */
export function assertOrderSchemaComplete(
  missing: MissingColumns[],
  production = process.env.NODE_ENV === 'production',
): void {
  if (!production || missing.length === 0) return;

  const detail = missing
    .map((entry) => `${entry.table} (${entry.columns.join(', ')})`)
    .join('; ');
  throw new Error(
    `Refusing to start: the order schema is missing required columns in ${detail}. ` +
      'Apply supabase/migrations (supabase db push) before serving production traffic.',
  );
}

/**
 * Health view for monitoring: the most recent boot-time probe, with no extra database
 * round trip. Until the boot check finishes it reports `unverified`.
 */
export function readOrderSchemaHealth(): OrderSchemaHealth {
  if (!isSupabaseConfigured()) return { status: 'disabled', missing: [] };
  return lastOrderSchemaHealth ?? { status: 'unverified', missing: [] };
}

/**
 * Boot-time warning. Configured with the project's Supabase credentials only; local runs
 * without a database stay quiet. The check is best-effort and never blocks the server.
 */
export async function checkOrderSchema(probe: ColumnProbe = probeColumns): Promise<MissingColumns[]> {
  if (!isSupabaseConfigured()) {
    lastOrderSchemaHealth = { status: 'disabled', missing: [] };
    return [];
  }

  try {
    const { missing, unverified } = await findMissingOrderColumns(probe);
    lastOrderSchemaHealth = summarizeOrderSchema({ missing, unverified });
    for (const entry of missing) {
      console.warn(
        `[schema] ${entry.table} is missing ${entry.columns.length} column(s) the order code needs: ` +
          `${entry.columns.join(', ')}. Checkout and fulfilment will fail until the migrations are applied. ` +
          'Run `supabase db push` (or apply supabase/migrations in the Supabase editor).',
      );
    }
    if (unverified) {
      console.warn('[schema] Could not verify the order schema; the database may be unreachable.');
    }
    return missing;
  } catch (error) {
    lastOrderSchemaHealth = { status: 'unverified', missing: [] };
    console.warn(
      '[schema] Order schema check failed:',
      error instanceof Error ? error.message : error,
    );
    return [];
  }
}
