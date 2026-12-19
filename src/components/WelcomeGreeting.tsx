import React, { useEffect, useMemo, useState } from 'react';
import { Moon, Sun, Sunset, X } from 'lucide-react';
import { buildGreeting } from '../lib/greeting';
import { t } from '../lib/i18n';
import { useMarket } from '../lib/market';

const SEEN_KEY = 'abu_greeting_seen';
const DISMISS_KEY = 'abu_greeting_dismissed';
/** How often the banner re-checks the clock. Cheap, and keeps "good afternoon" honest. */
const TICK_MS = 60_000;

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // A private-mode browser that refuses storage still gets the greeting.
  }
}

/**
 * A small, human hello at the top of the marketplace.
 *
 * It uses the shopper's first name when they are signed in, follows the time of day, and
 * keeps the same line all day before rotating — so it reads like someone behind the
 * counter noticed them, not like a rotating ad.
 */
export const WelcomeGreeting: React.FC<{ name?: string | null }> = ({ name }) => {
  // A live clock, so someone browsing from morning into afternoon is greeted correctly
  // without reloading the page.
  const [now, setNow] = useState(() => new Date());
  const daySeed = Math.floor(now.getTime() / 86_400_000);
  const [returning] = useState(() => readStorage(SEEN_KEY) !== null);
  const [dismissedDay, setDismissedDay] = useState(() => readStorage(DISMISS_KEY));

  useEffect(() => {
    const tick = () => setNow(new Date());
    const timer = window.setInterval(tick, TICK_MS);
    // A background tab throttles timers, so catch up the moment it is visible again.
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // Mark today as seen so tomorrow's hello is a "welcome back" rather than an introduction.
  useEffect(() => {
    writeStorage(SEEN_KEY, String(daySeed));
  }, [daySeed]);

  // Rebuilt when the language changes and again once its dictionary has loaded.
  const { language, textVersion } = useMarket();
  const greeting = useMemo(
    () => buildGreeting({ hour: now.getHours(), name, returning, seed: daySeed }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [now, name, returning, daySeed, language, textVersion],
  );

  // Dismissal lasts for the day it was made; a new day brings a new hello.
  if (dismissedDay === String(daySeed)) return null;

  const Icon = greeting.daypart === 'morning' ? Sun : greeting.daypart === 'afternoon' ? Sunset : Moon;
  const dismiss = () => {
    writeStorage(DISMISS_KEY, String(daySeed));
    setDismissedDay(String(daySeed));
  };

  return (
    <div className="max-w-[1440px] mx-auto w-full px-3 sm:px-6 pt-3">
      <div
        role="status"
        className="relative flex items-start gap-3 overflow-hidden rounded-2xl border border-[#F4CD97] bg-gradient-to-r from-[#FFF3E3] via-[#FFF9F1] to-[#F0F7FE] px-3.5 py-3 pl-4 shadow-[var(--shadow-card)] dark:border-[#7A5620] dark:from-[#241B0D] dark:via-[#192027] dark:to-[#0F1B26]"
      >
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-[3px] bg-gradient-to-b from-[#FFB020] via-[#FF864E] to-[#8df7c1]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-12 h-28 w-28 rounded-full bg-[#FFB020]/15 blur-2xl"
        />
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/85 text-[#B25E00] ring-1 ring-[#F4CD97] shadow-[0_4px_10px_-6px_rgba(178,94,0,0.7)] dark:bg-white/10 dark:text-[#FFC978] dark:ring-[#7A5620]">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-[13px] font-bold text-[#4C3101] dark:text-[#FFDFAF]">{greeting.salutation}</p>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#6B4E1F] dark:text-[#EBCEA7]">
            {greeting.message}
          </p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label={t('Dismiss greeting')}
          title={t('Dismiss for today')}
          className="ml-auto shrink-0 rounded p-0.5 text-[#8E6830] transition-colors hover:text-[#4C3101] dark:text-[#BC9A6B] dark:hover:text-[#FFDFAF]"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
