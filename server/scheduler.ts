import { dailyJobsHour } from './jobSettings.js';

/**
 * Runs ABU's scheduled work in three blocks, each claimed before it runs so that two callers at
 * the same moment (Supabase's 5-minute schedule, Vercel's daily cron, a long-running server) never
 * run the same block twice:
 *
 * - `orders_frequent`, at most every 4 minutes: the order sweep;
 * - `hourly`, at most every 58 minutes;
 * - `daily`, at most every 20 hours, and only from ABU_DAILY_JOBS_HOUR (UTC, 6 unless set).
 *
 * The periods are a little shorter than the schedule, so a call that comes a few seconds early
 * still counts. What each block does is wired in server.ts (see server/scheduledJobs.ts).
 */

const MINUTE = 60;

export interface SchedulerJobs {
  frequent(): Promise<unknown>;
  hourly(): Promise<unknown>;
  daily(): Promise<unknown>;
}

export interface SchedulerDeps extends SchedulerJobs {
  /** True for the one caller that may run `job` now (server/jobRuns.ts `claimJob`). */
  claim(job: string, everySeconds: number): Promise<boolean>;
  finish(job: string, summary: unknown): Promise<void>;
  dailyHour?: () => number;
  now?: () => number;
}

type BlockResult = unknown | { skipped: string } | { error: string };

export function createScheduler(deps: SchedulerDeps) {
  const { claim, finish } = deps;
  const now = deps.now ?? Date.now;
  const hour = deps.dailyHour ?? dailyJobsHour;

  async function block(job: string, everySeconds: number, work: () => Promise<unknown>): Promise<BlockResult> {
    let claimed: boolean;
    try {
      claimed = await claim(job, everySeconds);
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      console.error(`[jobs] could not claim ${job}:`, error);
      return { error };
    }
    if (!claimed) return { skipped: 'ran recently' };
    try {
      const result = await work();
      await finish(job, result);
      return result;
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      console.error(`[jobs] ${job} failed:`, error);
      await finish(job, { error });
      return { error };
    }
  }

  const runDaily = () =>
    new Date(now()).getUTCHours() >= hour()
      ? block('daily', 20 * 60 * MINUTE, deps.daily)
      : Promise.resolve({ skipped: `waits until ${hour()}:00` });

  return {
    /** Every 5 minutes: whatever is due. */
    async tick() {
      const frequent = await block('orders_frequent', 4 * MINUTE, deps.frequent);
      const hourly = await block('hourly', 58 * MINUTE, deps.hourly);
      const daily = await runDaily();
      return { frequent, hourly, daily };
    },
    /** Vercel's 6 AM backup: the daily block, unless the 5-minute schedule already ran it today. */
    daily: runDaily,
  };
}
