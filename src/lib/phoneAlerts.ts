/**
 * Phone notifications in the ABU app (mobile/), for sellers who get a new order.
 *
 * The app shows this site in a native window, and Capacitor puts its plugins on
 * `window.Capacitor` there. The push plugin is only in app builds made after it was added
 * (see docs/SELLER_ORDER_ALERTS.md), so everything here quietly does nothing in a browser or in
 * an older app.
 */

interface ListenerHandle {
  remove: () => Promise<void> | void;
}

type PermissionState = 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale';

export interface PushPlugin {
  checkPermissions: () => Promise<{ receive: PermissionState }>;
  requestPermissions: () => Promise<{ receive: PermissionState }>;
  register: () => Promise<void>;
  createChannel?: (channel: {
    id: string;
    name: string;
    description?: string;
    importance?: number;
    visibility?: number;
    vibration?: boolean;
  }) => Promise<void>;
  addListener: (event: string, listener: (payload: any) => void) => Promise<ListenerHandle> | ListenerHandle;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  isPluginAvailable?: (name: string) => boolean;
  getPlatform?: () => string;
  Plugins?: Record<string, unknown>;
}

type WindowWithCapacitor = { Capacitor?: CapacitorGlobal };

/** Where this phone's token is kept, so it can be forgotten on sign-out. */
export const PUSH_TOKEN_KEY = 'abu.pushToken';

/** The push plugin of the app this page runs in, or null in a browser or an app without it. */
export function pushPlugin(win: WindowWithCapacitor | undefined = typeof window === 'undefined' ? undefined : (window as WindowWithCapacitor)): PushPlugin | null {
  const cap = win?.Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  if (cap.isPluginAvailable && !cap.isPluginAvailable('PushNotifications')) return null;
  const plugin = cap.Plugins?.PushNotifications as PushPlugin | undefined;
  return plugin && typeof plugin.register === 'function' ? plugin : null;
}

function platformOf(win: WindowWithCapacitor | undefined): 'android' | 'ios' {
  return win?.Capacitor?.getPlatform?.() === 'ios' ? 'ios' : 'android';
}

/** Only pages of the shop open from a notification. */
export function linkFromNotification(action: any): string | null {
  const link = action?.notification?.data?.link;
  return typeof link === 'string' && link.startsWith('/') && !link.startsWith('//') ? link : null;
}

export interface PhoneAlertDeps {
  /** Whether the server wants this account asked (it sells something, and push is set up). */
  ask: () => Promise<boolean>;
  /** Hands the phone's token to the server. */
  save: (token: string, platform: 'android' | 'ios') => Promise<void>;
  /** Opens the page a tapped notification points to. */
  open: (link: string) => void;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  win?: WindowWithCapacitor;
}

/**
 * For a signed-in account: opens tapped notifications, and if the account sells something, asks
 * once to allow notifications and tells the server where to send them. Answers a function that
 * stops listening. Never throws.
 */
export function startPhoneAlerts(deps: PhoneAlertDeps): () => void {
  const win = deps.win ?? (typeof window === 'undefined' ? undefined : (window as WindowWithCapacitor));
  const plugin = pushPlugin(win);
  if (!plugin) return () => undefined;
  const storage = deps.storage === undefined ? (typeof localStorage === 'undefined' ? null : localStorage) : deps.storage;
  const handles: Array<Promise<ListenerHandle> | ListenerHandle> = [];
  let stopped = false;

  const listen = (event: string, listener: (payload: any) => void) => {
    try {
      handles.push(plugin.addListener(event, listener));
    } catch {
      // An app that does not know this event: nothing to listen for.
    }
  };

  // A notification tapped while the app was closed is held until someone listens, so this
  // goes first, before any network call.
  listen('pushNotificationActionPerformed', (action) => {
    const link = linkFromNotification(action);
    if (link) deps.open(link);
  });

  void (async () => {
    try {
      if (!(await deps.ask()) || stopped) return;
      let { receive } = await plugin.checkPermissions();
      if (receive === 'prompt' || receive === 'prompt-with-rationale') ({ receive } = await plugin.requestPermissions());
      if (receive !== 'granted' || stopped) return;
      // Its own channel, so a new order rings and shows on the lock screen even when the
      // seller has turned other ABU notifications down.
      await plugin
        .createChannel?.({
          id: 'orders',
          name: 'New orders',
          description: 'An order is paid or placed and waiting for you to pack it',
          importance: 5,
          visibility: 1,
          vibration: true,
        })
        .catch(() => undefined);
      listen('registration', ({ value }: { value?: string }) => {
        if (!value || stopped) return;
        storage?.setItem(PUSH_TOKEN_KEY, value);
        deps.save(value, platformOf(win)).catch((err) => console.warn('[phone alerts] could not save this phone:', err));
      });
      listen('registrationError', (err) => console.warn('[phone alerts] the phone refused notifications:', err));
      await plugin.register();
    } catch (err) {
      console.warn('[phone alerts] could not set up notifications:', err);
    }
  })();

  return () => {
    stopped = true;
    for (const handle of handles) {
      void Promise.resolve(handle)
        .then((h) => h.remove())
        .catch(() => undefined);
    }
  };
}

/** On sign-out: this phone stops getting the outgoing account's notifications. Never throws. */
export async function forgetThisPhone(
  forget: (token: string) => Promise<void>,
  storage: Pick<Storage, 'getItem' | 'removeItem'> | null = typeof localStorage === 'undefined' ? null : localStorage,
): Promise<void> {
  const token = storage?.getItem(PUSH_TOKEN_KEY);
  if (!token) return;
  storage?.removeItem(PUSH_TOKEN_KEY);
  await forget(token).catch(() => undefined);
}
