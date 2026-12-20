import { useSyncExternalStore } from 'react';
import { isNativeApp, startNativeApp } from './nativeApp';

/**
 * Getting ABU as an app: its own icon, its own full-screen window, straight to the shop.
 *
 * Android phones get the ABU Marketplace app itself (mobile/), downloaded from the shop until it
 * is on Google Play. Elsewhere, Chrome, Edge and Opera install the shop as an app through the
 * `beforeinstallprompt` event, and the install sheet shows the steps for other browsers. It never
 * suggests a plain "shortcut", which on Android would only save a link.
 */

/**
 * The Android app, built from mobile/ (see mobile/README.md). When it is on Google Play, point
 * `href` at its Play page instead.
 */
export const ANDROID_APP = {
  href: '/download/abu-marketplace.apk',
  version: '1.0',
  sizeMb: 1,
} as const;

/** Chrome and Android offer installation through this event; iPhones never send it. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice?: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let offer: InstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

const runningAsApp = () =>
  isNativeApp() ||
  window.matchMedia('(display-mode: standalone)').matches ||
  window.matchMedia('(display-mode: window-controls-overlay)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

/**
 * Which browser the visitor is in, for the install steps. Pure, so it can be tested with
 * any user agent.
 * - `ios`: iPhone or iPad. Every browser there installs through Share, then Add to Home Screen.
 * - `in-app`: the browser inside Facebook, Instagram, TikTok and the like. It cannot install.
 * - `android`: Chrome, Samsung Internet or another Android browser.
 * - `desktop`: Chrome, Edge or Opera on a computer.
 * - `mac-safari`: Safari on a Mac, which installs through File, then Add to Dock.
 * - `unsupported`: Firefox on a computer, which cannot install web apps.
 */
export type InstallPlatform = 'ios' | 'in-app' | 'android' | 'desktop' | 'mac-safari' | 'unsupported';

export function detectPlatform(userAgent: string, maxTouchPoints = 0, platform = ''): InstallPlatform {
  const ua = userAgent.toLowerCase();
  if (/fban|fbav|fb_iab|instagram|tiktok|bytedance|snapchat|line\/|twitter|linkedinapp|\bwv\)/.test(ua)) {
    return 'in-app';
  }
  if (/iphone|ipad|ipod/.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1)) return 'ios';
  if (/android/.test(ua)) return 'android';
  if (/firefox|fxios/.test(ua)) return 'unsupported';
  if (/macintosh|mac os x/.test(ua) && /safari/.test(ua) && !/chrome|chromium|crios|edg|opr/.test(ua)) {
    return 'mac-safari';
  }
  return 'desktop';
}

/** Called once at start-up, before React, because the browser's offer can arrive early. */
export function startInstallSupport(): void {
  startNativeApp();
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

/**
 * `ready`: the browser has offered to install the shop as an app, one tap away. Android phones
 * stay `android` either way: they get the real app, with that offer as the second choice.
 */
export type InstallState = 'installed' | 'ready' | InstallPlatform;

const readState = (): InstallState => {
  if (installed || runningAsApp()) return 'installed';
  const platform = detectPlatform(navigator.userAgent, navigator.maxTouchPoints, navigator.platform);
  if (platform === 'android') return platform;
  if (offer) return 'ready';
  return platform;
};

/** True when the browser has offered to install the shop as an app (Chrome, Edge, Samsung Internet). */
export function useWebAppOffer(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => offer !== null,
    () => false,
  );
}

export function useInstallState(): InstallState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    readState,
    () => 'desktop',
  );
}

/** Opens the browser's own install window. Resolves true when the visitor installs. */
export async function askToInstall(): Promise<boolean> {
  const current = offer;
  if (!current) return false;
  offer = null; // A browser offer can be used once; the browser sends a new one if they say no.
  changed();
  await current.prompt();
  const choice = await current.userChoice?.catch(() => undefined);
  if (choice?.outcome === 'accepted') {
    installed = true;
    changed();
    return true;
  }
  return false;
}
