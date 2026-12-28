/**
 * The timings of ABU's scheduled jobs, each with a default and one setting to change it.
 * A setting that is missing or not understood falls back to the default, never to "off".
 */

type Env = Record<string, string | undefined>;

const whole = (raw: string | undefined): number | null => {
  const text = String(raw ?? '').trim();
  return /^\d+$/.test(text) ? Number(text) : null;
};

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** A comma-separated list of whole numbers, or null when any part is not one. */
function wholeList(raw: string | undefined): number[] | null {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const parts = text.split(',').map((part) => whole(part));
  return parts.every((part): part is number => part !== null) ? parts : null;
}

/** How long an order chosen to be paid online waits for its money (ABU_UNPAID_ORDER_MINUTES). */
export const DEFAULT_UNPAID_ORDER_MINUTES = 45;
export function unpaidOrderMinutes(env: Env = process.env): number {
  const value = whole(env.ABU_UNPAID_ORDER_MINUTES);
  return value === null ? DEFAULT_UNPAID_ORDER_MINUTES : clamp(value, 15, 24 * 60);
}

/**
 * When a seller who has not packed a paid order is nudged, in minutes after the money arrived
 * (ABU_PACK_REMINDER_MINUTES). With the last nudge the buyer is told they can cancel.
 */
export const DEFAULT_PACK_REMINDER_MINUTES = [30, 90, 24 * 60];
export function packReminderMinutes(env: Env = process.env): number[] {
  const list = wholeList(env.ABU_PACK_REMINDER_MINUTES);
  if (!list) return [...DEFAULT_PACK_REMINDER_MINUTES];
  const steps = [...new Set(list.map((value) => clamp(value, 5, 14 * 24 * 60)))].sort((a, b) => a - b).slice(0, 5);
  return steps.length ? steps : [...DEFAULT_PACK_REMINDER_MINUTES];
}

/**
 * Days before the Anbarr Pay deadline when sellers without a linked account are reminded
 * (ABU_ANBARR_REMINDER_DAYS). 0 is the day their listings hide. With February 1 that is
 * January 15, January 25, January 31 and February 1.
 */
export const DEFAULT_ANBARR_REMINDER_DAYS = [17, 7, 1, 0];
export function anbarrReminderDays(env: Env = process.env): number[] {
  const list = wholeList(env.ABU_ANBARR_REMINDER_DAYS);
  if (!list) return [...DEFAULT_ANBARR_REMINDER_DAYS];
  const days = [...new Set(list.map((value) => clamp(value, 0, 90)))].sort((a, b) => b - a).slice(0, 6);
  return days.length ? days : [...DEFAULT_ANBARR_REMINDER_DAYS];
}

/** How long a parcel may be with a rider before admins are told (ABU_STUCK_DELIVERY_HOURS). */
export const DEFAULT_STUCK_DELIVERY_HOURS = 24;
export function stuckDeliveryHours(env: Env = process.env): number {
  const value = whole(env.ABU_STUCK_DELIVERY_HOURS);
  return value === null ? DEFAULT_STUCK_DELIVERY_HOURS : clamp(value, 2, 30 * 24);
}

/** A seller is told when an item has fewer than this many left (ABU_LOW_STOCK_BELOW). */
export const DEFAULT_LOW_STOCK_BELOW = 3;
export function lowStockBelow(env: Env = process.env): number {
  const value = whole(env.ABU_LOW_STOCK_BELOW);
  return value === null ? DEFAULT_LOW_STOCK_BELOW : clamp(value, 1, 1000);
}

/** The hour (Freetown time, which is UTC) from which the daily jobs may run (ABU_DAILY_JOBS_HOUR). */
export const DEFAULT_DAILY_JOBS_HOUR = 6;
export function dailyJobsHour(env: Env = process.env): number {
  const value = whole(env.ABU_DAILY_JOBS_HOUR);
  return value === null ? DEFAULT_DAILY_JOBS_HOUR : clamp(value, 0, 23);
}

/** Whether a job is on. Each can be turned off with its own setting set to "off". */
export function jobOn(name: string, env: Env = process.env): boolean {
  return String(env[name] ?? '').trim().toLowerCase() !== 'off';
}
