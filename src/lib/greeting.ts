/**
 * The marketplace's welcome message.
 *
 * A shop that says "good morning" back is a shop that noticed you. These lines are
 * chosen by the time of day and rotate once per day (stable across a page load), so the
 * greeting feels personal without flickering or repeating every time a visitor blinks.
 */

export type Daypart = 'morning' | 'afternoon' | 'evening';

export interface Greeting {
  daypart: Daypart;
  /** "Good morning" or "Good morning, Fatmata". */
  salutation: string;
  /** One warm sentence shown under the salutation. */
  message: string;
  /** True when this is the visitor's first visit on this device. */
  firstVisit: boolean;
}

const MESSAGES: Record<Daypart, string[]> = {
  morning: [
    'The market is up early with you. Whatever you came looking for, we hope you find it — and something that makes you smile.',
    'Good things start early. Take your time looking around; we are really glad you are here.',
    'A fresh morning deserves a fresh find. You matter to this market, and we do not forget it.',
  ],
  afternoon: [
    'Hope your day is treating you kindly. We have kept the good stuff close, so take your time.',
    'The afternoon is yours. Look around, ask questions, and buy only what you love.',
    'Thank you for spending part of your day here. It genuinely means something to us.',
  ],
  evening: [
    'Long day? Kick back. The marketplace is still open, and you are always welcome here.',
    'Evenings are for the good things. Browse slowly — there is no rush.',
    'Before the day ends, know this: you are the reason we keep this market open.',
  ],
};

const FIRST_VISIT_MESSAGE =
  'Welcome to ABU Marketplace. We built this for people like you — take a look around, and tell us what you would like to see.';

/** morning before noon, afternoon before 5pm, evening after that (and overnight). */
export function daypartFor(hour: number): Daypart {
  if (!Number.isFinite(hour)) return 'afternoon';
  const h = ((Math.trunc(hour) % 24) + 24) % 24;
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  return 'evening';
}

const PLACEHOLDER_NAMES = /^(shopper|guest|customer|user|there)$/i;

/**
 * The first name only, trimmed to something short enough for a salutation and
 * capitalised so an email handle like "fouad" still reads like a name.
 */
export function firstName(name: string | null | undefined): string {
  const raw = (name ?? '').trim().split(/\s+/)[0] ?? '';
  if (!raw || PLACEHOLDER_NAMES.test(raw)) return '';
  const first = raw.slice(0, 24);
  return first.charAt(0).toUpperCase() + first.slice(1);
}

export interface GreetingInput {
  /** Local hour, 0–23. Defaults to the current time. */
  hour?: number;
  /** Full name; only the first name is used. */
  name?: string | null;
  /** False on the visitor's first visit, which gets a welcome instead of a welcome back. */
  returning?: boolean;
  /** Changes which line is picked; the same seed always gives the same message. */
  seed?: number;
}

export function buildGreeting(input: GreetingInput = {}): Greeting {
  const hour = input.hour ?? new Date().getHours();
  const daypart = daypartFor(hour);
  const returning = input.returning ?? true;
  const name = firstName(input.name);

  const lines = MESSAGES[daypart];
  const seed = Number.isFinite(input.seed) ? Math.trunc(input.seed as number) : 0;
  const index = ((seed % lines.length) + lines.length) % lines.length;

  return {
    daypart,
    salutation: name ? `Good ${daypart}, ${name}` : `Good ${daypart}`,
    message: returning ? lines[index] : FIRST_VISIT_MESSAGE,
    firstVisit: !returning,
  };
}
