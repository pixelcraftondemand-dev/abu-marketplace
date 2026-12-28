import type { MailResult } from './mailer.js';
import type { SendLedger } from './jobRuns.js';
import type { SellerNudge } from './sellerNudges.js';

/**
 * Daily: tells sellers when an item has fewer than ABU_LOW_STOCK_BELOW left (3 unless set), and
 * again if it sells out. One message per seller per day lists every item newly low or sold out.
 *
 * Each item is told about once while it stays low, and once more when it sells out. When the
 * seller restocks it to the threshold or above, that is forgotten, so the next drop is told again.
 *
 * The very first run only takes note of what is already low or sold out, without telling anyone:
 * those sellers did not just see a drop, and a launch-day pile of emails would bury the real ones.
 */

/** Marks that the first run has taken note of what was already low. */
export const LOW_STOCK_BASELINE = '__baseline';

export const LOW_STOCK = 'low_stock';

export interface StockItem {
  productId: string;
  title: string;
  stock: number;
  ownerId: string;
  /** Lower-case, or empty. */
  ownerEmail: string;
  ownerName: string;
}

export interface LowStockLine {
  productId: string;
  title: string;
  stock: number;
}

export interface LowStockMailInput {
  to: string;
  ownerName: string;
  items: LowStockLine[];
  below: number;
}

export interface LowStockDeps {
  below: number;
  items(): Promise<StockItem[]>;
  ledger: SendLedger;
  /** Saves the in-app message; false when it could not be saved. */
  notify(ownerId: string, title: string, body: string): Promise<boolean>;
  sendEmail(input: LowStockMailInput): Promise<MailResult>;
  nudge?(nudge: SellerNudge): Promise<unknown>;
}

export interface LowStockSummary {
  checked: number;
  low: number;
  sellersTold: number;
  emailed: number;
  failed: number;
  /** Items noted without a message on the first run. */
  noted?: number;
}

/** "low" with some left, "out" when sold out, null when there is enough. */
export function stockState(stock: number, below: number): 'low' | 'out' | null {
  if (!Number.isFinite(stock)) return null;
  if (stock <= 0) return 'out';
  return stock < below ? 'low' : null;
}

export function lowStockNotice(items: LowStockLine[]): { title: string; body: string } {
  const out = items.filter((item) => item.stock <= 0);
  const low = items.filter((item) => item.stock > 0);
  const parts = [
    out.length ? `Sold out: ${out.map((item) => item.title).join(', ')}.` : '',
    low.length ? `Almost gone: ${low.map((item) => `${item.title} (${item.stock} left)`).join(', ')}.` : '',
  ].filter(Boolean);
  return {
    title: out.length && !low.length ? 'An item has sold out' : 'Some items are running low',
    body: `${parts.join(' ')} Update how many you have so buyers can keep ordering.`,
  };
}

export async function remindLowStock(deps: LowStockDeps): Promise<LowStockSummary> {
  const summary: LowStockSummary = { checked: 0, low: 0, sellersTold: 0, emailed: 0, failed: 0 };
  const items = await deps.items();
  const restocked: string[] = [];
  const byOwner = new Map<string, { owner: StockItem; items: Array<StockItem & { state: 'low' | 'out' }> }>();
  for (const item of items) {
    summary.checked += 1;
    const state = stockState(item.stock, deps.below);
    if (!state) {
      restocked.push(`${item.productId}:low`, `${item.productId}:out`);
      continue;
    }
    summary.low += 1;
    // Restocked after selling out but still low: a later sell-out is news again.
    if (state === 'low') restocked.push(`${item.productId}:out`);
    const entry = byOwner.get(item.ownerId) ?? { owner: item, items: [] };
    entry.items.push({ ...item, state });
    byOwner.set(item.ownerId, entry);
  }

  if (await deps.ledger.claim(LOW_STOCK, LOW_STOCK_BASELINE)) {
    summary.noted = 0;
    for (const { items: own } of byOwner.values()) {
      for (const item of own) if (await deps.ledger.claim(LOW_STOCK, `${item.productId}:${item.state}`)) summary.noted += 1;
    }
    return summary;
  }

  // Only keys that were told about before need forgetting.
  const known = await deps.ledger.claimed(LOW_STOCK, restocked);
  await deps.ledger.forget(LOW_STOCK, [...known]);

  for (const { owner, items: own } of byOwner.values()) {
    const claimed: Array<{ key: string; item: LowStockLine }> = [];
    try {
      for (const item of own) {
        const key = `${item.productId}:${item.state}`;
        if (await deps.ledger.claim(LOW_STOCK, key)) {
          claimed.push({ key, item: { productId: item.productId, title: item.title, stock: Math.max(0, item.stock) } });
        }
      }
      if (!claimed.length) continue;
      const lines = claimed.map(({ item }) => item);
      const notice = lowStockNotice(lines);
      const saved = await deps.notify(owner.ownerId, notice.title, notice.body);
      const mail: MailResult = owner.ownerEmail
        ? await deps.sendEmail({ to: owner.ownerEmail, ownerName: owner.ownerName, items: lines, below: deps.below })
        : { status: 'failed', error: 'no email address' };
      if (!saved && mail.status === 'failed') {
        for (const { key } of claimed) await deps.ledger.release(LOW_STOCK, key);
        summary.failed += 1;
        continue;
      }
      summary.sellersTold += 1;
      if (mail.status === 'sent') summary.emailed += 1;
      await deps.nudge?.({
        kind: 'low_stock',
        ownerId: owner.ownerId,
        title: notice.title,
        body: notice.body,
        link: '/',
      });
    } catch (err) {
      summary.failed += 1;
      console.error(`[low-stock] could not tell ${owner.ownerId}:`, err instanceof Error ? err.message : err);
    }
  }
  return summary;
}
