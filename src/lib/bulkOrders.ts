/**
 * The seller's bulk order screen, the parts that need no React: the shapes the server sends,
 * splitting a long selection into requests, adding up their answers, the CSV export and
 * the packing slips. Matching server code: server/bulkOrders.ts.
 */

export type OrderView = 'to_pack' | 'to_send' | 'on_the_way' | 'delivered' | 'all';
export type BulkAction = 'packed' | 'dispatched';

export interface BulkOrderRow {
  orderId: string;
  trackingNumber: string;
  status: 'placed' | 'packed' | 'dispatched' | 'delivered' | 'cancelled' | 'failed';
  orderStatus: string;
  awaitingPayment: boolean;
  state: string;
  recipientName: string;
  phone: string;
  streetAddress: string;
  destinationId: string;
  destinationName?: string;
  itemsSummary: string;
  items: Array<{ title: string; quantity: number }>;
  quantity: number;
  totalSLE: number;
  createdAt: string;
  paymentMethod: string;
  paymentHeld: boolean;
  riderName: string;
  riderPhone: string;
}

export interface BulkOrderFilter {
  view: OrderView;
  /** Days as the seller typed them, YYYY-MM-DD, in their own time zone. */
  fromDay?: string;
  toDay?: string;
  q?: string;
}

export interface BulkOrderPage {
  rows: BulkOrderRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<OrderView, number>;
  /** When the server read the list; "all that match" is taken as of this moment. */
  asOf: string;
  truncated: boolean;
}

export interface BulkResult {
  orderId: string;
  outcome: 'updated' | 'unchanged' | 'skipped';
  reason?: string;
}

export interface BulkSummary {
  updated: number;
  unchanged: number;
  skipped: number;
  results: BulkResult[];
}

/** Orders per request: small enough to show progress, well under the server's 100. */
export const BULK_CHUNK = 50;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The first moment of a day in the seller's own time zone, as the server reads times. */
export function dayStart(day?: string): string | undefined {
  if (!day || !DAY.test(day)) return undefined;
  const date = new Date(`${day}T00:00:00`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** The last moment of a day in the seller's own time zone. */
export function dayEnd(day?: string): string | undefined {
  if (!day || !DAY.test(day)) return undefined;
  const date = new Date(`${day}T23:59:59.999`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** The list's query string. `before` keeps "all that match" to what the seller was looking at. */
export function bulkQuery(
  filter: BulkOrderFilter,
  options: { page?: number; pageSize?: number; all?: boolean; before?: string } = {},
): string {
  const params = new URLSearchParams({ view: filter.view });
  const from = dayStart(filter.fromDay);
  const to = dayEnd(filter.toDay);
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  if (filter.q?.trim()) params.set('q', filter.q.trim());
  if (options.before) params.set('before', options.before);
  if (options.all) params.set('all', '1');
  else {
    params.set('page', String(options.page ?? 1));
    params.set('pageSize', String(options.pageSize ?? 50));
  }
  return params.toString();
}

export function chunk<T>(items: T[], size = BULK_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export const EMPTY_SUMMARY: BulkSummary = { updated: 0, unchanged: 0, skipped: 0, results: [] };

export function addSummaries(a: BulkSummary, b: BulkSummary): BulkSummary {
  return {
    updated: a.updated + b.updated,
    unchanged: a.unchanged + b.unchanged,
    skipped: a.skipped + b.skipped,
    results: [...a.results, ...b.results],
  };
}

/**
 * Skipped orders grouped by reason, largest group first, so 300 unpaid orders read as one
 * line instead of 300.
 */
export function skippedByReason(summary: BulkSummary): Array<{ reason: string; orderIds: string[] }> {
  const groups = new Map<string, string[]>();
  for (const result of summary.results) {
    if (result.outcome !== 'skipped') continue;
    const reason = result.reason || 'Could not update this order';
    groups.set(reason, [...(groups.get(reason) || []), result.orderId]);
  }
  return [...groups].map(([reason, orderIds]) => ({ reason, orderIds })).sort((a, b) => b.orderIds.length - a.orderIds.length);
}

/** A spreadsheet cell: quoted, and never read as a formula by Excel or Sheets. */
function cell(value: unknown): string {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

const CSV_HEADER = [
  'Tracking number',
  'Order ID',
  'Order date',
  'Stage',
  'Buyer',
  'Phone',
  'Address',
  'Area',
  'Items',
  'Quantity',
  'Total (SLE)',
  'Payment',
  'Courier',
  'Courier phone',
];

/** The selected orders as a CSV file a spreadsheet opens directly. */
export function ordersCsv(rows: BulkOrderRow[]): string {
  const lines = rows.map((row) =>
    [
      row.trackingNumber,
      row.orderId,
      row.createdAt,
      row.state,
      row.recipientName,
      row.phone,
      row.streetAddress,
      row.destinationName || row.destinationId,
      row.items.map((item) => `${item.title} x ${item.quantity}`).join('; '),
      row.quantity,
      row.totalSLE,
      row.paymentMethod === 'cash' ? 'Pay on delivery' : row.paymentHeld ? 'Paid, held by DealGuard' : 'Paid online',
      row.riderName,
      row.riderPhone,
    ]
      .map(cell)
      .join(','),
  );
  // The byte order mark makes Excel read Krio and French letters correctly.
  return `\uFEFF${[CSV_HEADER.map(cell).join(','), ...lines].join('\r\n')}\r\n`;
}

const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

export interface SlipLabels {
  title: string;
  deliverTo: string;
  phone: string;
  payOnDelivery: string;
  paidOnline: string;
  total: string;
}

/** One printable page per order: who it goes to, what goes in the box and how it is paid for. */
export function packingSlipsHtml(rows: BulkOrderRow[], labels: SlipLabels, storeName = 'ABU Marketplace'): string {
  const money = (value: number) => `SLE ${Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  const slips = rows
    .map(
      (row) => `<section class="slip">
  <header><strong>${escapeHtml(storeName)}</strong><span>${escapeHtml(labels.title)}</span></header>
  <p class="tracking">${escapeHtml(row.trackingNumber || row.orderId)}</p>
  <p class="date">${escapeHtml(new Date(row.createdAt).toLocaleDateString())}</p>
  <h2>${escapeHtml(labels.deliverTo)}</h2>
  <p><strong>${escapeHtml(row.recipientName)}</strong><br>${escapeHtml(row.streetAddress)}${
        row.destinationName ? `<br>${escapeHtml(row.destinationName)}` : ''
      }</p>
  <p>${escapeHtml(labels.phone)}: ${escapeHtml(row.phone)}</p>
  <table>${row.items.map((item) => `<tr><td class="box">&#9744;</td><td>${escapeHtml(item.title)}</td><td class="qty">&times; ${escapeHtml(item.quantity)}</td></tr>`).join('')}</table>
  <p class="pay">${escapeHtml(row.paymentMethod === 'cash' ? labels.payOnDelivery : labels.paidOnline)} &middot; ${escapeHtml(labels.total)}: ${escapeHtml(money(row.totalSLE))}</p>
</section>`,
    )
    .join('\n');
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${escapeHtml(labels.title)}</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 0; color: #111; }
  .slip { padding: 24px; page-break-after: always; break-after: page; }
  .slip:last-child { page-break-after: auto; break-after: auto; }
  header { display: flex; justify-content: space-between; border-bottom: 2px solid #111; padding-bottom: 8px; }
  .tracking { font-size: 22px; font-weight: 800; letter-spacing: 1px; margin: 12px 0 0; }
  .date { margin: 2px 0 12px; color: #555; }
  h2 { font-size: 13px; text-transform: uppercase; margin: 12px 0 4px; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  td { border-bottom: 1px solid #ccc; padding: 6px 4px; }
  .box { width: 24px; font-size: 18px; }
  .qty { text-align: right; white-space: nowrap; font-weight: 700; }
  .pay { margin-top: 12px; font-weight: 700; }
</style></head><body>
${slips}
</body></html>`;
}
