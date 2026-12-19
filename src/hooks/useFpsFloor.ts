import { useEffect, useState } from 'react';

/** Frames a second below which motion reads as stutter rather than movement. */
export const FPS_FLOOR = 24;

/** Frames a second from a count of frames drawn over `elapsedMs`. */
export function framesPerSecond(frames: number, elapsedMs: number): number {
  return elapsedMs > 0 ? (frames * 1000) / elapsedMs : 0;
}

/**
 * Whether a decorative animation may keep running on this device.
 *
 * It measures the frame rate once, for about a second after a short warm-up, while the page
 * is visible. If the device draws fewer than 24 frames a second, the answer turns false and
 * the caller shows its still picture for the rest of the visit. A hidden tab draws no frames
 * at all, so hiding the page restarts the measurement instead of failing it.
 */
export function useFpsFloor(minFps = FPS_FLOOR, sampleMs = 1000, warmupMs = 300): boolean {
  const [smooth, setSmooth] = useState(true);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return;

    let raf = 0;
    let start = 0;
    let frames = 0;
    let done = false;

    const restart = () => {
      start = 0;
      frames = 0;
    };

    const tick = (now: number) => {
      if (done) return;
      if (document.visibilityState !== 'visible') {
        restart();
      } else if (!start) {
        start = now;
      } else {
        frames += 1;
        const elapsed = now - start;
        if (elapsed >= sampleMs) {
          done = true;
          if (framesPerSecond(frames, elapsed) < minFps) setSmooth(false);
          return;
        }
      }
      raf = window.requestAnimationFrame(tick);
    };

    const warmup = window.setTimeout(() => {
      raf = window.requestAnimationFrame(tick);
    }, warmupMs);
    document.addEventListener('visibilitychange', restart);

    return () => {
      done = true;
      window.clearTimeout(warmup);
      window.cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', restart);
    };
  }, [minFps, sampleMs, warmupMs]);

  return smooth;
}
