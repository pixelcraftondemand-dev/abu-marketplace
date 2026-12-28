import type { MailResult } from './mailer.js';
import type { SendLedger } from './jobRuns.js';
import type { SellerNudge } from './sellerNudges.js';

/**
 * Reminds sellers who still have no approved Anbarr Pay link before their listings hide
 * (server/anbarrRequirement.ts). Runs with the daily jobs.
 *
 * The reminders go a set number of days before the deadline (ABU_ANBARR_REMINDER_DAYS: 17, 7, 1
 * and 0, which with February 1 is January 15, January 25, January 31 and February 1). Each
 * goes once per seller: it is claimed before it is sent, and a day that was missed (the schedule
 * was off) sends that day's reminder late, never the ones before it as well. A seller who links
 * gets nothing more. Nothing goes after the day listings hide, because their dashboard says it.
 */

export const ANBARR_LINK_REMINDER = 'anbarr_link_reminder';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface UnlinkedSeller {
  ownerId: string;
  /** Lower-case, or empty when the application had none. */
  email: string;
  ownerName: string;
  /** The stores and listings this owner sells under, for the message. */
  sellerNames: string[];
}

export interface AnbarrLinkReminderInput {
  to: string;
  ownerName: string;
  sellerNames: string[];
  /** When their listings hide (ISO). */
  hideFrom: string;
  /** 0 on the day they hide. */
  daysLeft: number;
}

export interface AnbarrLinkReminderDeps {
  /** Whether the rule is on, and when listings hide (ms), or null when nothing ever hides. */
  enabled: boolean;
  graceUntil: number | null;
  /** Days before the deadline, largest first (ABU_ANBARR_REMINDER_DAYS). */
  days: number[];
  /** Every owner of a live store or listing whose link is not approved. */
  unlinkedSellers(): Promise<UnlinkedSeller[]>;
  ledger: Pick<SendLedger, 'claim' | 'release'>;
  /** Saves the in-app reminder; false when it could not be saved. */
  notify(ownerId: string, title: string, body: string): Promise<boolean>;
  sendEmail(input: AnbarrLinkReminderInput): Promise<MailResult>;
  nudge?(nudge: SellerNudge): Promise<unknown>;
  now?: () => number;
}

export interface AnbarrLinkReminderSummary {
  /** Days before the deadline of the reminder due today, or null when none is. */
  stage: number | null;
  unlinked: number;
  reminded: number;
  emailed: number;
  failed: number;
  skipped?: string;
}

/**
 * Which reminder is due at `now`: the latest one whose day has come, as long as the next one's day
 * has not. Returns its days-before number, or null when none is due.
 */
export function dueStage(graceUntil: number, days: number[], now: number): number | null {
  const stages = [...new Set(days)].sort((a, b) => b - a);
  // The deadline day itself counts until it ends.
  if (now >= graceUntil + DAY_MS) return null;
  let due: number | null = null;
  for (const before of stages) {
    if (now >= graceUntil - before * DAY_MS) due = before;
  }
  return due;
}

/** The in-app reminder. */
export function anbarrLinkNotice(daysLeft: number, hideFrom: string): { title: string; body: string } {
  const day = new Date(hideFrom).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Africa/Freetown' });
  if (daysLeft <= 0) {
    return {
      title: 'Your listings are hidden until you link Anbarr Pay',
      body:
        'From today, buyers cannot see or order your listings, because your ABU account has no approved Anbarr Pay link. ' +
        'Link your account in your seller hub and approve it in the Anbarr Pay app. Your listings come back as soon as you do.',
    };
  }
  const when = daysLeft === 1 ? 'tomorrow' : `in ${daysLeft} days`;
  return {
    title: `Link Anbarr Pay before ${day}`,
    body:
      `Your listings will be hidden ${when}, on ${day}, unless you link a verified Anbarr Pay account. ` +
      'Your earnings are paid into it. Link it in your seller hub and approve it in the Anbarr Pay app with your PIN.',
  };
}

export async function remindUnlinkedSellers(deps: AnbarrLinkReminderDeps): Promise<AnbarrLinkReminderSummary> {
  const now = (deps.now ?? Date.now)();
  const summary: AnbarrLinkReminderSummary = { stage: null, unlinked: 0, reminded: 0, emailed: 0, failed: 0 };
  if (!deps.enabled) return { ...summary, skipped: 'the Anbarr Pay rule is off' };
  if (deps.graceUntil === null) return { ...summary, skipped: 'no date to hide listings' };
  const stage = dueStage(deps.graceUntil, deps.days, now);
  summary.stage = stage;
  if (stage === null) return summary;

  const hideFrom = new Date(deps.graceUntil).toISOString();
  const deadline = hideFrom.slice(0, 10);
  // Counted from now, so a seller who joins between two reminders is told the real number of days.
  const daysLeft = Math.max(0, Math.ceil((deps.graceUntil - now) / DAY_MS));
  const notice = anbarrLinkNotice(daysLeft, hideFrom);
  for (const seller of await deps.unlinkedSellers()) {
    summary.unlinked += 1;
    const key = `${seller.ownerId}:${deadline}:${stage}`;
    try {
      if (!(await deps.ledger.claim(ANBARR_LINK_REMINDER, key))) continue;
      const saved = await deps.notify(seller.ownerId, notice.title, notice.body);
      const mail: MailResult = seller.email
        ? await deps.sendEmail({ to: seller.email, ownerName: seller.ownerName, sellerNames: seller.sellerNames, hideFrom, daysLeft })
        : { status: 'failed', error: 'no email address' };
      if (!saved && mail.status === 'failed') {
        // Nothing reached them, so the next run tries again.
        await deps.ledger.release(ANBARR_LINK_REMINDER, key);
        summary.failed += 1;
        continue;
      }
      summary.reminded += 1;
      if (mail.status === 'sent') summary.emailed += 1;
      await deps.nudge?.({
        kind: 'anbarr_link',
        ownerId: seller.ownerId,
        title: notice.title,
        body: notice.body,
        link: '/',
        entityId: deadline,
      });
    } catch (err) {
      summary.failed += 1;
      console.error(`[anbarr-link] could not remind ${seller.ownerId}:`, err instanceof Error ? err.message : err);
    }
  }
  return summary;
}
