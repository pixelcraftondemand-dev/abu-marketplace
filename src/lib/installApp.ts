import { useSyncExternalStore } from 'react';

/** Chrome and Android offer installation through this event; iPhones never send it. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

let offer: InstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

const runningAsApp = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

const isIPhone = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Called once at start-up, before React, because the browser's offer can arrive early. */
export function startInstallSupport(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    offer = event as InstallPromptEvent;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    offer = null;
    installed = true;
    changed();
  });
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // The site works the same without it; it just cannot open offline.
      });
    });
  }
}

export type InstallState = 'ready' | 'iphone' | 'manual' | 'installed';

const readState = (): InstallState => {
  if (installed || runningAsApp()) return 'installed';
  if (offer) return 'ready';
  return isIPhone() ? 'iphone' : 'manual';
};

export function useInstallState(): InstallState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    readState,
    () => 'manual',
  );
}

export async function askToInstall(): Promise<void> {
  const current = offer;
  if (!current) return;
  offer = null; // A browser offer can be used once.
  await current.prompt();
  changed();
}
