/**
 * The few things the shop does differently inside the ABU Marketplace phone app (see mobile/).
 * The app is this same site in a native window, which adds "ABUMarketplaceApp/<version>" to the
 * user agent and, on Android, a `window.abuApp` message channel.
 */
interface AppChannel {
  postMessage: (message: string) => void;
}

declare global {
  interface Window {
    abuApp?: AppChannel;
    /** Called by the Android app when Back is pressed. False means "nothing open to close". */
    abuBack?: () => boolean;
  }
}

export function isNativeAppAgent(userAgent: string): boolean {
  return /\bABUMarketplaceApp\//.test(userAgent);
}

export function isNativeApp(): boolean {
  return typeof navigator !== 'undefined' && isNativeAppAgent(navigator.userAgent);
}

function send(message: Record<string, string>) {
  try {
    window.abuApp?.postMessage(JSON.stringify(message));
  } catch {
    // An older app version: the page works the same without it.
  }
}

/** Matches the phone's bottom bar to the light or dark look chosen in the shop. */
export function tellAppTheme(theme: 'light' | 'dark') {
  send({ type: 'theme', value: theme });
}

/** The phone's own share sheet, which Android's in-app browser does not provide by itself. */
export function shareSheet(): ((data: { title: string; text: string; url: string }) => Promise<void>) | null {
  if (typeof navigator === 'undefined') return null;
  if (typeof navigator.share === 'function') return (data) => navigator.share(data);
  if (isNativeApp() && typeof window !== 'undefined' && window.abuApp) {
    return async ({ title, text, url }) => send({ type: 'share', title, text: `${text}\n${url}` });
  }
  return null;
}

/** "Close", "Back" or "Cancel" in English, French and Portuguese, as the shop's buttons say it. */
const CLOSE_LABEL = /^(close|back|cancel|fermer|retour|annuler|fechar|voltar|cancelar)\b/i;

function isShown(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  const style = el.ownerDocument.defaultView?.getComputedStyle(el);
  return !style || (style.display !== 'none' && style.visibility !== 'hidden' && style.pointerEvents !== 'none');
}

/** The stacking level an element shows at: its own z-index, or that of the layer it sits in. */
function layerOf(el: HTMLElement): number {
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    const z = Number.parseInt(node.ownerDocument.defaultView?.getComputedStyle(node).zIndex ?? '', 10);
    if (Number.isFinite(z)) return z;
  }
  return 0;
}

const closeButtonIn = (scope: HTMLElement | null) =>
  scope
    ? [...scope.querySelectorAll<HTMLButtonElement>('button[aria-label]')].find((el) =>
        CLOSE_LABEL.test(el.getAttribute('aria-label') ?? ''),
      )
    : undefined;

/**
 * Presses the Close button of whatever is open on top: a window, a drawer or a sheet. The shop's
 * windows are full-screen layers (`fixed inset-0`) or marked as dialogs. False when nothing is
 * open, so the app can go back a page instead.
 */
export function closeTopmost(doc: Document = document): boolean {
  const open = [...doc.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"], .fixed.inset-0')]
    .filter(isShown)
    .map((el, order) => ({ el, order, layer: layerOf(el) }))
    .sort((a, b) => a.layer - b.layer || a.order - b.order);
  const top = open.at(-1)?.el;
  if (!top) return false;
  const button = closeButtonIn(top) ?? closeButtonIn(top.closest<HTMLElement>('.fixed.inset-0'));
  // A window whose Close is switched off is busy, such as placing an order: stay put.
  if (button) {
    if (!button.disabled) button.click();
    return true;
  }
  // Windows without a labelled button close on Escape or when the dimmed area around them is tapped.
  top.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  (top.closest<HTMLElement>('.fixed.inset-0') ?? top).click();
  return true;
}

/**
 * Google does not allow its sign-in page inside phone apps, so the app hides "Continue with
 * Google" and people sign in with the code sent to their email, as on the website.
 */
export const APP_ONLY_STYLES = [
  'html[data-native-app] .cl-socialButtonsRoot, html[data-native-app] .cl-dividerRow { display: none !important; }',
  // Keep the shop between the phone's status bar (clock, battery) and its Back/Home buttons.
  // The header's navy reaches up behind the clock; the bottom tabs' colour reaches down behind
  // the buttons; full-screen windows and sheets stop at both bars.
  'html[data-native-app] header.sticky { padding-top: var(--app-top, 0px); }',
  'html[data-native-app] .fixed.inset-0 { top: var(--app-top, 0px); bottom: var(--app-bottom, 0px); }',
  'html[data-native-app] [data-bottom-bar] { padding-bottom: calc(0.375rem + var(--app-bottom, 0px)) !important; }',
  'html[data-native-app] body { padding-bottom: var(--app-bottom, 0px); }',
].join('\n');

/** Space the phone's own bars take when the app draws the page underneath them. */
export const FALLBACK_BARS = { top: 44, bottom: 48 } as const;

/**
 * How much room to leave at the top and bottom, in CSS pixels. The phone reports its bars when
 * it can; when the app window already stops at the bars (the page is shorter than the screen),
 * no room is needed; otherwise the usual Android bar sizes are used.
 */
export function barSpace(reported: { top: number; bottom: number }, screenHeight: number, pageHeight: number) {
  if (reported.top > 0 || reported.bottom > 0) return reported;
  if (screenHeight - pageHeight > 16) return { top: 0, bottom: 0 };
  return { ...FALLBACK_BARS };
}

function fitBetweenSystemBars() {
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)';
  document.body.append(probe);
  const styles = getComputedStyle(probe);
  const reported = { top: parseFloat(styles.paddingTop) || 0, bottom: parseFloat(styles.paddingBottom) || 0 };
  probe.remove();
  const space = barSpace(reported, window.screen.height, window.innerHeight);
  const root = document.documentElement.style;
  root.setProperty('--app-top', `${space.top}px`);
  root.setProperty('--app-bottom', `${space.bottom}px`);
}

/** Called once at start-up: Back closes what is open before it leaves the page. */
export function startNativeApp(): void {
  if (!isNativeApp()) return;
  document.documentElement.dataset.nativeApp = 'true';
  const style = document.createElement('style');
  style.textContent = APP_ONLY_STYLES;
  document.head.append(style);
  fitBetweenSystemBars();
  window.addEventListener('orientationchange', () => setTimeout(fitBetweenSystemBars, 300));
  window.abuBack = () => closeTopmost();
}
