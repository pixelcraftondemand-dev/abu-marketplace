import type { MailResult } from './mailer.js';
import { EMPTY_STORE_REMINDER } from '../src/lib/emptyStore.js';

/**
 * Reminds the owners of live stores with nothing for sale to add a product.
 *
 * Runs once a day from the daily cron. Each store gets at most three reminders: the first a
 * day after approval, the next four days later, the last ten days after that. They stop as
 * soon as the store has a product. Every reminder is saved as an in-app notification first,
 * and that saved row is what stops the same reminder going out twice; if it cannot be
 * saved, no email goes either.
 */

/** Days to wait: after approval, then after each reminder. Its length is the most sent. */
export const REMINDER_GAPS_DAYS = [1, 4, 10] as const;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface RemindersSent {
  count: number;
  /** When the latest reminder went, or null if none has. */
  lastAt: string | null;
}

/** True when an empty store's owner is due their next reminder. */
export function emptyStoreReminderDue(approvedAt: string | null, sent: RemindersSent, now: Date): boolean {
  if (sent.count >= REMINDER_GAPS_DAYS.length) return false;
  const since = Date.parse((sent.count === 0 ? approvedAt : sent.lastAt) || '');
  if (Number.isNaN(since)) return false;
  return now.getTime() - since >= REMINDER_GAPS_DAYS[sent.count] * DAY_MS;
}

export interface EmptyStoreCandidate {
  storeId: string;
  storeName: string;
  slug: string;
  ownerId: string | null;
  ownerEmail: string;
  ownerName: string | null;
  approvedAt: string | null;
  productCount: number;
}

export interface EmptyStoreReminderInput {
  to: string;
  ownerName: string | null;
  storeName: string;
  storeSlug: string;
  approvedAt: string | null;
  /** 1 for the first reminder; the last one says it is the last. */
  reminderNumber: number;
  totalReminders: number;
}

export interface EmptyStoreDeps {
  stores(): Promise<EmptyStoreCandidate[]>;
  remindersSent(ownerId: string, storeId: string): Promise<RemindersSent>;
  /** Saves the in-app reminder; false when it could not be saved. */
  record(ownerId: string, storeId: string, title: string, body: string): Promise<boolean>;
  sendEmail(input: EmptyStoreReminderInput): Promise<MailResult>;
  now?: () => Date;
}

export interface EmptyStoreSummary {
  checked: number;
  empty: number;
  reminded: number;
  emailed: number;
  /** Stores whose application has no account to attach the reminder to. */
  noAccount: number;
  failed: number;
}

/** The in-app reminder: what the owner reads in the notification list. */
export function emptyStoreNotice(storeName: string): { title: string; body: string } {
  return {
    title: 'Your store has nothing for sale yet',
    body: `${storeName} is live, but buyers cannot order until you add a product. It takes a few minutes: a photo, a price and how many you have.`,
  };
}

export async function remindEmptyStores(deps: EmptyStoreDeps): Promise<EmptyStoreSummary> {
  const now = (deps.now ?? (() => new Date()))();
  const summary: EmptyStoreSummary = { checked: 0, empty: 0, reminded: 0, emailed: 0, noAccount: 0, failed: 0 };

  for (const store of await deps.stores()) {
    summary.checked += 1;
    if (store.productCount > 0) continue;
    summary.empty += 1;
    if (!store.ownerId) {
      // Without an account there is nowhere to keep count, so nothing is sent at all.
      summary.noAccount += 1;
      continue;
    }
    try {
      const sent = await deps.remindersSent(store.ownerId, store.storeId);
      if (!emptyStoreReminderDue(store.approvedAt, sent, now)) continue;

      const notice = emptyStoreNotice(store.storeName);
      if (!(await deps.record(store.ownerId, store.storeId, notice.title, notice.body))) {
        summary.failed += 1;
        continue;
      }
      summary.reminded += 1;

      const mail = await deps.sendEmail({
        to: store.ownerEmail,
        ownerName: store.ownerName,
        storeName: store.storeName,
        storeSlug: store.slug,
        approvedAt: store.approvedAt,
        reminderNumber: sent.count + 1,
        totalReminders: REMINDER_GAPS_DAYS.length,
      });
      // "logged" means no email service is set up: the in-app reminder still went.
      if (mail.status === 'sent') summary.emailed += 1;
      else if (mail.status === 'failed') summary.failed += 1;
    } catch (error) {
      summary.failed += 1;
      console.error(`[empty-stores] could not remind ${store.storeId}:`, error instanceof Error ? error.message : error);
    }
  }

  return summary;
}

export { EMPTY_STORE_REMINDER };
