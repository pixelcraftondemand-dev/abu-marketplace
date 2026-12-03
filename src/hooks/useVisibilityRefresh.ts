import { useEffect, useRef } from 'react';

/**
 * Re-runs a read when the tab regains focus and quietly on an interval while it stays
 * visible, so state an admin changes elsewhere lands without a page reload. The latest
 * callback is always the one called; failures are the callback's business.
 */
export function useVisibilityRefresh(
  refresh: () => void | Promise<void>,
  intervalMs = 60_000,
): void {
  const refreshRef = useRef(refresh);

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') void refreshRef.current();
    };
    window.addEventListener('focus', refreshIfVisible);
    const timer = window.setInterval(refreshIfVisible, intervalMs);
    return () => {
      window.removeEventListener('focus', refreshIfVisible);
      window.clearInterval(timer);
    };
  }, [intervalMs]);
}
