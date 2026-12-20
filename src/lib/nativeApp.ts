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
export const APP_ONLY_STYLES =
  'html[data-native-app] .cl-socialButtonsRoot, html[data-native-app] .cl-dividerRow { display: none !important; }';

/** Called once at start-up: Back closes what is open before it leaves the page. */
export function startNativeApp(): void {
  if (!isNativeApp()) return;
  document.documentElement.dataset.nativeApp = 'true';
  const style = document.createElement('style');
  style.textContent = APP_ONLY_STYLES;
  document.head.append(style);
  window.abuBack = () => closeTopmost();
}
