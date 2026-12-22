import { internationalPhone } from './serviceForms';
import { SHARE_ORIGIN } from './share';

/**
 * The deliveries a rider opened on this phone.
 *
 * Each one comes from the link its seller or ABU sent, /?run=<tracking number>.<code>, so a rider
 * needs no account and sees only the parcels they were given.
 */
export interface RunKey {
  order: string;
  code: string;
}

const STORAGE_KEY = 'abu.rider.runs';

/** Reads a delivery from its link, or from "ABU-SL-7KQ2-M4XZ 482913" typed by hand. */
export function readRunKey(value: string | null | undefined): RunKey | null {
  const match = /(ABU[A-Z0-9-]{4,30})[.\s]+(\d{6})\s*$/i.exec(value ?? '');
  return match ? { order: match[1].toUpperCase(), code: match[2] } : null;
}

export function runLink(run: RunKey): string {
  return `${SHARE_ORIGIN}/?run=${run.order}.${run.code}`;
}

/** Opens WhatsApp on the rider's number with their link ready; without a number they are picked there. */
export function sendRunLink(run: RunKey, riderPhone?: string | null): string {
  const text = `ABU delivery ${run.order}. Open this link for the address and what to do:\n${runLink(run)}`;
  const digits = riderPhone ? internationalPhone(riderPhone).replace('+', '') : '';
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function savedRuns(): RunKey[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(saved) ? saved.filter((run) => readRunKey(`${run?.order} ${run?.code}`)) : [];
  } catch {
    return [];
  }
}

export function saveRuns(runs: RunKey[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(runs.slice(0, 40)));
  } catch {
    // Private browsing: the open delivery still works, it just is not remembered.
  }
}
