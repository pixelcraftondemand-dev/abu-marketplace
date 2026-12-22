import React, { Component, createContext, lazy, Suspense, useContext, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw } from 'lucide-react';
import { t } from '../lib/i18n';

/**
 * Parts of the shop that load on first use. A phone's connection can drop just as one is
 * fetched, and a page left open during an update asks for files that are gone, so a part that
 * does not arrive says so in its own place and offers another try. The page around it stays.
 */

/** Where a part shows: in the page, in a card, as a window, as a shut window, or unannounced. */
type Place = 'page' | 'card' | 'window' | 'shut' | 'quiet';
const PlaceContext = createContext<Place>('page');

/** A download that hangs longer than this is treated as one that failed. */
const GIVE_UP_AFTER_MS = 20_000;

function inTime<T>(work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('This part of the shop took too long to arrive.')), GIVE_UP_AFTER_MS);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** Asks three times over two seconds: most dropped connections are back by then. */
async function fetchPart<M>(load: () => Promise<M>): Promise<M> {
  for (const pause of [500, 1500]) {
    try {
      return await load();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }
  return load();
}

const shopAnswers = () => fetch('/index.html', { cache: 'no-store' }).then((res) => res.ok, () => false);

/**
 * Wraps a named export in React.lazy, so a panel only a few visitors open (the merchant
 * hub with its charts, the admin tools, the tracking map) ships in its own file instead
 * of the bundle every shopper downloads on a mobile connection.
 */
export function lazyNamed<M, K extends keyof M>(load: () => Promise<M>, name: K): M[K] {
  const fetched = () =>
    lazy(async () => ({
      default: (await inTime(fetchPart(load)))[name] as unknown as React.ComponentType<any>,
    }));
  let part: ReturnType<typeof fetched> | null = null;

  function Part(props: { onClose?: () => void }) {
    const place = useContext(PlaceContext);
    const [attempt, setAttempt] = useState(0);
    const Current = useMemo(() => (part ??= fetched()), [attempt]);
    const startOver = () => setAttempt((n) => n + 1);
    return (
      <Boundary
        key={attempt}
        place={place}
        // React remembers a failed part, so the next try needs a new one.
        onFailed={() => (part = null)}
        onReopened={startOver}
        instead={
          <PartMissing
            place={place}
            onClose={props.onClose}
            onTryAgain={async () => {
              await inTime(load());
              startOver();
            }}
          />
        }
      >
        <Suspense fallback={<PartArriving place={place} />}>
          <Current {...props} />
        </Suspense>
      </Boundary>
    );
  }
  // Typed as the original component so callers keep full prop checking.
  return Part as unknown as M[K];
}

/** Keeps an error inside the part it happened in; without this, React clears the whole page. */
class Boundary extends Component<
  { place: Place; instead: React.ReactNode; children: React.ReactNode; onFailed?: () => void; onReopened?: () => void },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onFailed?.();
  }

  componentDidUpdate(before: { place: Place }) {
    if (this.state.failed && before.place === 'shut' && this.props.place !== 'shut') this.props.onReopened?.();
  }

  render() {
    return this.state.failed ? this.props.instead : this.props.children;
  }
}

/** The room a part's spinner or message takes: over the page for a window, in the flow otherwise. */
function Room({ place, children }: { place: Place; children: React.ReactNode }) {
  if (place === 'shut' || place === 'quiet') return null;
  if (place === 'window') {
    // In the body, because a blurred header would trap a fixed layer inside itself.
    return createPortal(
      <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">{children}</div>,
      document.body,
    );
  }
  return (
    <div className={`flex items-center justify-center p-4 ${place === 'card' ? 'min-h-56' : 'min-h-[40svh]'}`}>{children}</div>
  );
}

/** Shown while a part's code arrives on the first open. */
function PartArriving({ place }: { place: Place }) {
  return (
    <Room place={place}>
      <span
        role="status"
        aria-label="Loading"
        className="inline-block h-8 w-8 animate-spin rounded-full border-2 border-emerald-500/30 border-t-emerald-500"
      />
    </Room>
  );
}

const BUTTON = 'flex h-11 cursor-pointer items-center justify-center gap-2 rounded px-5 text-sm font-bold transition-colors';

function PartMissing({ place, onTryAgain, onClose }: { place: Place; onTryAgain: () => Promise<void>; onClose?: () => void }) {
  const [trying, setTrying] = useState(false);
  const tryAgain = async () => {
    setTrying(true);
    try {
      await onTryAgain();
    } catch {
      // The shop answers but this file does not come: the page is from before an update.
      if (await shopAnswers()) window.location.reload();
      else setTrying(false);
    }
  };
  return (
    <Room place={place}>
      <div
        role="alert"
        onKeyDown={(event) => event.key === 'Escape' && onClose?.()}
        className="w-full max-w-xs space-y-4 rounded-lg border border-[#DCE1E5] bg-white p-5 text-center dark:border-[#1E2E3D] dark:bg-[#0F1B26]"
      >
        <p className="text-sm font-semibold text-[#0B3B60] dark:text-slate-100">
          {t('This did not open. Check your connection and try again.')}
        </p>
        <div className="flex justify-center gap-2">
          <button
            type="button"
            autoFocus
            disabled={trying}
            onClick={() => void tryAgain()}
            className={`${BUTTON} bg-[#0B3B60] text-white hover:bg-[#002541] disabled:opacity-60`}
          >
            <RefreshCw className={`h-4 w-4 ${trying ? 'animate-spin' : ''}`} aria-hidden="true" />
            {t('Try again')}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className={`${BUTTON} border border-[#DCE1E5] text-[#0B3B60] hover:bg-[#EEF2F5] dark:border-[#1E2E3D] dark:text-slate-100 dark:hover:bg-[#132536]`}
            >
              {t('Close')}
            </button>
          )}
        </div>
      </div>
    </Room>
  );
}

/**
 * Mounts its children the first time `open` turns true and keeps them mounted after
 * that, so a closed modal keeps its drafts and tab exactly as it did before code
 * splitting, while visitors who never open it never download it.
 */
export function MountWhenOpened({ open, children }: { open: boolean; children: React.ReactNode }) {
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  if (!open && !opened) return null;
  return <PlaceContext.Provider value={open ? 'window' : 'shut'}>{children}</PlaceContext.Provider>;
}

/** The spot for a lazily loaded page view, or for a `card` inside another part. */
export function DeferredView({ card = false, children }: { card?: boolean; children: React.ReactNode }) {
  return <PlaceContext.Provider value={card ? 'card' : 'page'}>{children}</PlaceContext.Provider>;
}

/** Around the whole shop: if it breaks, a shopper gets a button to start again, not a white page. */
export function PageBoundary({ children }: { children: React.ReactNode }) {
  return (
    <Boundary place="page" instead={<PartMissing place="page" onTryAgain={async () => window.location.reload()} />}>
      {children}
    </Boundary>
  );
}

/**
 * Mounts its children once the browser is idle after the first paint (at most `maxWaitMs`
 * later), so helpers like the assistant never compete with the shop for the first load.
 */
export function WhenIdle({ children, maxWaitMs = 2000 }: { children: React.ReactNode; maxWaitMs?: number }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
      .requestIdleCallback;
    if (idle) {
      const id = idle(() => setReady(true), { timeout: maxWaitMs });
      return () => (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(() => setReady(true), Math.min(800, maxWaitMs));
    return () => window.clearTimeout(timer);
  }, [maxWaitMs]);
  return ready ? <PlaceContext.Provider value="quiet">{children}</PlaceContext.Provider> : null;
}
