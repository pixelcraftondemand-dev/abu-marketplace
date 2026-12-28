import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';

/**
 * Two small guards that make the scheduled jobs safe to start from more than one place at once
 * (Supabase's 5-minute schedule, Vercel's daily cron, a long-running server, shop visits):
 *
 * - `claimJob` lets one run of a job start per period. Two schedulers calling at the same moment
 *   get one "yes" between them, decided in one statement in the database
 *   (supabase/migrations/20261228120000_scheduled_jobs.sql).
 * - `claimSend` marks one message as sent before it goes, so the same reminder can never go
 *   twice, even when two runs overlap. The second run's claim is refused by the table's key.
 *
 * Without a database (local development) both are kept in memory for this process.
 */

const memoryRuns = new Map<string, number>();
const memorySends = new Set<string>();

/** True when this caller may run `job` now; false when another run started less than `everySeconds` ago. */
export async function claimJob(job: string, everySeconds: number, now = Date.now()): Promise<boolean> {
  if (!isSupabaseConfigured()) {
    const last = memoryRuns.get(job);
    if (last !== undefined && now - last < everySeconds * 1000) return false;
    memoryRuns.set(job, now);
    return true;
  }
  const { data, error } = await supabaseAdmin.rpc('claim_scheduled_job', { p_job: job, p_every_seconds: everySeconds });
  if (error) throw new Error(`Could not start ${job}: ${error.message}`);
  return data === true;
}

/** Writes down what the run did, for anyone checking on the jobs. Never throws. */
export async function finishJob(job: string, summary: unknown): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const { error } = await supabaseAdmin
    .from('scheduled_job_runs')
    .update({ finished_at: new Date().toISOString(), summary: summary ?? null })
    .eq('job', job);
  if (error) console.error(`[jobs] could not record ${job}:`, error.message);
}

/**
 * Claims one message before it is sent. True: this caller sends it. False: it was already sent
 * (or is being sent right now by another run). A failed read throws, so nothing goes out twice.
 */
export async function claimSend(job: string, key: string): Promise<boolean> {
  if (!isSupabaseConfigured()) {
    const id = `${job}\u0000${key}`;
    if (memorySends.has(id)) return false;
    memorySends.add(id);
    return true;
  }
  const { error } = await supabaseAdmin.from('scheduled_sends').insert({ job, key });
  if (!error) return true;
  if (error.code === '23505') return false;
  throw new Error(`Could not record a message for ${job}: ${error.message}`);
}

/** Gives a claim back, when nothing reached the person, so the next run tries again. */
export async function releaseSend(job: string, key: string): Promise<void> {
  if (!isSupabaseConfigured()) {
    memorySends.delete(`${job}\u0000${key}`);
    return;
  }
  const { error } = await supabaseAdmin.from('scheduled_sends').delete().eq('job', job).eq('key', key);
  if (error) console.error(`[jobs] could not give back a claim for ${job}:`, error.message);
}

/** Forgets these claims, so the same message may go again later (a product restocked, then low again). */
export async function forgetSends(job: string, keys: string[]): Promise<void> {
  if (!keys.length) return;
  if (!isSupabaseConfigured()) {
    for (const key of keys) memorySends.delete(`${job}\u0000${key}`);
    return;
  }
  for (let i = 0; i < keys.length; i += 200) {
    const { error } = await supabaseAdmin.from('scheduled_sends').delete().eq('job', job).in('key', keys.slice(i, i + 200));
    if (error) console.error(`[jobs] could not reset ${job}:`, error.message);
  }
}

/** Which of these keys are claimed already. A failed read throws. */
export async function claimedSends(job: string, keys: string[]): Promise<Set<string>> {
  if (!keys.length) return new Set();
  if (!isSupabaseConfigured()) return new Set(keys.filter((key) => memorySends.has(`${job}\u0000${key}`)));
  const found = new Set<string>();
  for (let i = 0; i < keys.length; i += 200) {
    const { data, error } = await supabaseAdmin
      .from('scheduled_sends')
      .select('key')
      .eq('job', job)
      .in('key', keys.slice(i, i + 200));
    if (error) throw new Error(`Could not read sent messages for ${job}: ${error.message}`);
    for (const row of (data || []) as Array<{ key: string }>) found.add(row.key);
  }
  return found;
}

/** The guards as one object, so the jobs can be tested without a database. */
export interface SendLedger {
  claim(job: string, key: string): Promise<boolean>;
  release(job: string, key: string): Promise<void>;
  forget(job: string, keys: string[]): Promise<void>;
  claimed(job: string, keys: string[]): Promise<Set<string>>;
}

export const sendLedger: SendLedger = { claim: claimSend, release: releaseSend, forget: forgetSends, claimed: claimedSends };
