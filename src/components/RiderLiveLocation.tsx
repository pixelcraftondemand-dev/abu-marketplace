import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, MapPin, Radio, ShieldCheck, Square, Truck, X } from 'lucide-react';
import { distanceKm } from '../lib/deliveryLocation';
import { api, type RiderRun } from '../services/api';

interface RiderLiveLocationProps {
  isOpen: boolean;
  onClose: () => void;
  runs: RiderRun[];
  onShowToast?: (message: string) => void;
}

/** How often a fresh fix is pushed while the rider moves. */
const SEND_INTERVAL_MS = 5_000;
/** Standing still, now and then is enough to show the phone is still there. */
const STANDING_INTERVAL_MS = 20_000;
const MOVED_KM = 0.01;

interface Fix {
  latitude: number;
  longitude: number;
  accuracy: number | null;
}

function when(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
}

/**
 * The rider's live location page.
 *
 * While sharing, the phone's GPS fix is posted to every parcel this rider has out for
 * delivery, every few seconds. A failed upload keeps the latest fix in memory and
 * retries on the next tick, so a weak connection on the road does not stop the map.
 */
export const RiderLiveLocation: React.FC<RiderLiveLocationProps> = ({
  isOpen,
  onClose,
  runs,
  onShowToast,
}) => {
  const activeRuns = runs.filter((run) => run.orderStatus === 'in_transit');

  const [isSharing, setIsSharing] = useState(false);
  const [status, setStatus] = useState<'idle' | 'locating' | 'live' | 'error'>('idle');
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [lastSentAt, setLastSentAt] = useState<string | null>(null);
  const [error, setError] = useState('');

  const watchRef = useRef<number | null>(null);
  const latestFixRef = useRef<Fix | null>(null);
  const lastSentRef = useRef(0);
  const lastSentFixRef = useRef<Fix | null>(null);
  const sendingRef = useRef(false);
  const activeRunsRef = useRef<RiderRun[]>(activeRuns);
  const flushRef = useRef<() => Promise<void>>(async () => undefined);

  useEffect(() => {
    activeRunsRef.current = activeRuns;
  }, [activeRuns]);

  const stop = useCallback(() => {
    if (watchRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchRef.current);
    }
    watchRef.current = null;
    setIsSharing(false);
    setStatus('idle');
  }, []);

  /** Sends the latest fix to every run this rider has in transit. */
  const flush = useCallback(async () => {
    const fix = latestFixRef.current;
    const targets = activeRunsRef.current;
    if (!fix || targets.length === 0 || sendingRef.current) return;
    const sent = lastSentFixRef.current;
    const moved = !sent || distanceKm({ lat: sent.latitude, lon: sent.longitude }, { lat: fix.latitude, lon: fix.longitude }) >= MOVED_KM;
    if (!moved && Date.now() - lastSentRef.current < STANDING_INTERVAL_MS) return;

    sendingRef.current = true;
    try {
      await Promise.all(
        targets.map((run) =>
          api.uploadRiderPosition(
            run.id,
            run.code,
            fix.latitude,
            fix.longitude,
            fix.accuracy ?? undefined,
          ),
        ),
      );
      lastSentRef.current = Date.now();
      lastSentFixRef.current = fix;
      setLastSentAt(new Date().toISOString());
      setError('');
    } catch (err) {
      // The fix stays in memory; the interval retries it on the next tick.
      setError(
        err instanceof Error
          ? `${err.message}. Check your connection; ABU will retry automatically.`
          : 'Could not send your location. ABU will retry automatically.',
      );
    } finally {
      sendingRef.current = false;
    }
  }, []);

  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  const handleFix = useCallback((position: GeolocationPosition) => {
    latestFixRef.current = {
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
      accuracy: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
    };
    setAccuracy(latestFixRef.current.accuracy);
    setStatus('live');
    setError('');
    if (Date.now() - lastSentRef.current >= SEND_INTERVAL_MS) {
      void flushRef.current();
    }
  }, []);

  const start = () => {
    if (activeRuns.length === 0) {
      setError('No parcel is out for delivery yet.');
      return;
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setError('This browser cannot share a location. Use a phone browser with GPS.');
      return;
    }
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      setError('Location sharing needs a secure (https) connection.');
      return;
    }

    setError('');
    setStatus('locating');
    setIsSharing(true);
    watchRef.current = navigator.geolocation.watchPosition(
      handleFix,
      (geoError) => {
        const message =
          geoError.code === geoError.PERMISSION_DENIED
            ? 'Location permission is blocked. Allow location for ABU in your browser settings, then start again.'
            : geoError.code === geoError.TIMEOUT
              ? 'The GPS timed out. Move where the sky is visible and keep the page open.'
              : 'The phone could not get a GPS fix yet. Move where the sky is visible.';
        setError(message);
        setStatus('error');
        if (geoError.code === geoError.PERMISSION_DENIED) stop();
      },
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 },
    );
  };

  // Push the latest fix even when the GPS is stationary, and stop when the page closes.
  useEffect(() => {
    if (!isSharing) return;
    const timer = window.setInterval(() => void flushRef.current(), SEND_INTERVAL_MS);
    // A phone that locks itself stops sending, so the screen is asked to stay on.
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const keepOn = async () => {
      if (document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return;
      const got = await navigator.wakeLock.request('screen').catch(() => null);
      if (over) void got?.release();
      else lock = got;
    };
    void keepOn();
    document.addEventListener('visibilitychange', keepOn);
    return () => {
      over = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', keepOn);
      void lock?.release().catch(() => undefined);
    };
  }, [isSharing]);

  useEffect(() => {
    if (!isOpen) {
      stop();
      return;
    }
    return () => stop();
  }, [isOpen, stop]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="rider-live-title"
      className="fixed inset-0 z-[70] flex flex-col bg-[#FAF9F6] text-[#1A242D] dark:bg-[#091118] dark:text-[#F1F5F9]"
    >
      <header className="shrink-0 border-b border-slate-200 bg-[#002541] text-white dark:border-[#144b77]">
        <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-3 px-3 py-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#8df7c1]/15">
              <Radio className="h-5 w-5 text-[#8df7c1]" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 id="rider-live-title" className="truncate text-sm font-black">
                Live location
              </h1>
              <p className="text-[11px] text-[#cce6fe]">Let the buyer follow the parcel on the map</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stop();
              onClose();
            }}
            aria-label="Close live location"
            className="rounded-full bg-black/30 p-1.5 text-white hover:bg-black/50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl space-y-3 px-3 py-4 sm:px-4">
          <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#1E2E3D] dark:bg-[#0E1720]">
            <div className="flex items-start gap-2.5">
              <Truck className="mt-0.5 h-5 w-5 shrink-0 text-[#00875A]" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-black">Parcels out for delivery</h2>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                  Your location is shared only for these runs, and only while this page is
                  sharing. Stop any time with the button below.
                </p>
              </div>
            </div>

            {activeRuns.length === 0 ? (
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                Nothing is out for delivery yet. Collect a parcel first, then come back here.
              </p>
            ) : (
              <ul className="mt-3 space-y-1.5">
                {activeRuns.map((run) => (
                  <li
                    key={run.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-[11px] dark:border-[#1E2E3D]"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-[#00875A]" aria-hidden="true" />
                      <span className="truncate font-semibold">
                        {run.recipientName || 'Recipient'} · {run.streetAddress || run.destinationName}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono slashed-zero font-bold text-[#0B3B60] dark:text-[#38BDF8]">
                      {run.trackingNumber || run.id}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section
            className={`rounded-2xl border p-4 ${
              status === 'live'
                ? 'border-[#00875A]/40 bg-[#F1FBF5] dark:border-[#8df7c1]/30 dark:bg-[#06301f]'
                : 'border-slate-200 bg-white dark:border-[#1E2E3D] dark:bg-[#0E1720]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-black">
                {status === 'live' ? (
                  <>
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#00875A] opacity-60" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#00875A]" />
                    </span>
                    Sharing your location
                  </>
                ) : status === 'locating' ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-[#0B3B60] dark:text-[#8df7c1]" aria-hidden="true" />
                    Getting a GPS fix
                  </>
                ) : status === 'error' ? (
                  <>
                    <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
                    Location not shared yet
                  </>
                ) : (
                  <>
                    <Radio className="h-4 w-4 text-slate-500 dark:text-slate-300" aria-hidden="true" />
                    Sharing is off
                  </>
                )}
              </span>
              {lastSentAt && (
                <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  Sent {when(lastSentAt)}
                </span>
              )}
            </div>

            <dl className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
              <div className="rounded-lg bg-black/5 px-2.5 py-2 dark:bg-white/5">
                <dt className="text-slate-500 dark:text-slate-400">GPS accuracy</dt>
                <dd className="font-bold">{accuracy === null ? 'Waiting' : `about ${Math.round(accuracy)} m`}</dd>
              </div>
              <div className="rounded-lg bg-black/5 px-2.5 py-2 dark:bg-white/5">
                <dt className="text-slate-500 dark:text-slate-400">Parcels updated</dt>
                <dd className="font-bold">{isSharing ? activeRuns.length : 0}</dd>
              </div>
            </dl>

            {error && (
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                {error}
              </p>
            )}

            <div className="mt-3">
              {isSharing ? (
                <button
                  type="button"
                  onClick={() => {
                    stop();
                    onShowToast?.('Live location sharing stopped');
                  }}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#D84315] px-4 text-xs font-bold text-white hover:bg-[#b8380f]"
                >
                  <Square className="h-3.5 w-3.5" aria-hidden="true" />
                  Stop sharing
                </button>
              ) : (
                <button
                  type="button"
                  onClick={start}
                  disabled={activeRuns.length === 0}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#00875A] px-4 text-xs font-bold text-white hover:bg-[#00704A] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                  Start sharing location
                </button>
              )}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#1E2E3D] dark:bg-[#0E1720]">
            <h2 className="flex items-center gap-1.5 text-xs font-black">
              <ShieldCheck className="h-4 w-4 text-[#00875A]" aria-hidden="true" />
              Who sees your location
            </h2>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
              Only the buyer of these parcels, the selling store and ABU admins can open the
              live map. Your position is not shown publicly and is not attached to your phone
              number on the map.
            </p>
            <p className="mt-2 flex items-start gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#00875A]" aria-hidden="true" />
              Closing this page stops sharing. Keep it open, with the screen on, while driving.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
};

export default RiderLiveLocation;
