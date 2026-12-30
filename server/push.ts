import { createSign } from 'node:crypto';
import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';

/**
 * Phone notifications for the ABU app through Firebase Cloud Messaging (FCM), using its HTTP v1
 * API with a service account, so no Firebase package is needed on the server.
 *
 * Off until FIREBASE_SERVICE_ACCOUNT holds the service account key (the JSON file Firebase gives,
 * as it is or base64-encoded). See docs/SELLER_ORDER_ALERTS.md.
 */

export interface ServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

export type PushPlatform = 'android' | 'ios';

export interface PushMessage {
  title: string;
  body: string;
  /** A page in the shop to open when the notification is tapped, such as "/?inbox=1". */
  link?: string;
  /** The Android notification channel; the app creates "orders" for new orders. */
  channel?: string;
}

/** What happened to one device. `gone` means FCM no longer knows the token, so it is removed. */
export type PushOutcome = 'sent' | 'gone' | 'failed';

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const REQUEST_TIMEOUT_MS = 8_000;

/** Reads the service account from FIREBASE_SERVICE_ACCOUNT, or null when push is not set up. */
export function serviceAccountFromEnv(raw: string | undefined = process.env.FIREBASE_SERVICE_ACCOUNT): ServiceAccount | null {
  const text = String(raw || '').trim();
  if (!text) return null;
  let json: any;
  try {
    json = JSON.parse(text.startsWith('{') ? text : Buffer.from(text, 'base64').toString('utf8'));
  } catch {
    console.error('[push] FIREBASE_SERVICE_ACCOUNT is not a service account key; phone alerts are off');
    return null;
  }
  const projectId = String(json?.project_id || '');
  const clientEmail = String(json?.client_email || '');
  const privateKey = String(json?.private_key || '').replace(/\\n/g, '\n');
  if (!projectId || !clientEmail || !privateKey.includes('PRIVATE KEY')) {
    console.error('[push] FIREBASE_SERVICE_ACCOUNT is missing project_id, client_email or private_key; phone alerts are off');
    return null;
  }
  return { projectId, clientEmail, privateKey };
}

const base64url = (value: string | Buffer) => Buffer.from(value).toString('base64url');

/** The signed request Google swaps for an access token (RS256, valid for an hour). */
export function signedAssertion(account: ServiceAccount, nowSeconds: number): string {
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({ iss: account.clientEmail, scope: SCOPE, aud: TOKEN_URL, iat: nowSeconds, exp: nowSeconds + 3600 }),
  );
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${base64url(signer.sign(account.privateKey))}`;
}

async function timed(fetcher: FetchLike, url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetcher(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Only pages on the shop itself may be opened from a notification. */
export function safeLink(link: string | undefined): string {
  return link && link.startsWith('/') && !link.startsWith('//') ? link : '/?inbox=1';
}

export interface PushSender {
  send(token: string, message: PushMessage): Promise<PushOutcome>;
}

export function createPushSender(
  account: ServiceAccount,
  { fetch: fetcher = fetch as FetchLike, now = () => Date.now() }: { fetch?: FetchLike; now?: () => number } = {},
): PushSender {
  let cached: { token: string; expiresAt: number } | null = null;

  async function accessToken(): Promise<string> {
    if (cached && cached.expiresAt > now() + 60_000) return cached.token;
    const res = await timed(fetcher, TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: signedAssertion(account, Math.floor(now() / 1000)),
      }).toString(),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      throw new Error(`Google refused the Firebase sign-in (${res.status}${data.error ? `: ${data.error}` : ''})`);
    }
    cached = { token: data.access_token, expiresAt: now() + (Number(data.expires_in) || 3600) * 1000 };
    return cached.token;
  }

  return {
    async send(token, message) {
      try {
        const res = await timed(fetcher, `https://fcm.googleapis.com/v1/projects/${account.projectId}/messages:send`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: {
              token,
              notification: { title: message.title, body: message.body },
              data: { link: safeLink(message.link) },
              android: {
                priority: 'HIGH',
                notification: {
                  channel_id: message.channel || 'orders',
                  sound: 'default',
                  default_vibrate_timings: true,
                  notification_priority: 'PRIORITY_HIGH',
                },
              },
              apns: { payload: { aps: { sound: 'default' } } },
            },
          }),
        });
        if (res.ok) return 'sent';
        const data: any = await res.json().catch(() => ({}));
        const reason = String(
          data?.error?.details?.find((detail: any) => detail?.errorCode)?.errorCode || data?.error?.status || '',
        );
        // The app was removed, or the token was never valid: stop sending to it.
        if (res.status === 404 || reason === 'UNREGISTERED' || (res.status === 400 && reason === 'INVALID_ARGUMENT')) {
          return 'gone';
        }
        console.error(`[push] FCM refused a notification (${res.status} ${reason})`);
        return 'failed';
      } catch (err) {
        console.error('[push] could not reach FCM:', err instanceof Error ? err.message : err);
        return 'failed';
      }
    },
  };
}

let fromEnv: PushSender | null | undefined;

/** The sender built from the environment, or null while push is not set up. */
export function pushSender(): PushSender | null {
  if (fromEnv === undefined) {
    const account = serviceAccountFromEnv();
    fromEnv = account ? createPushSender(account) : null;
  }
  return fromEnv;
}

/** A device token as FCM hands it out: long, and only letters, digits and a few marks. */
export function isPushToken(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 20 && value.length <= 4096 && /^[A-Za-z0-9_:\-.]+$/.test(value);
}

/** Remembers that this phone belongs to this account now. */
export async function savePushDevice(userId: string, token: string, platform: PushPlatform): Promise<void> {
  if (!isSupabaseConfigured()) throw new Error('The database is not configured');
  const { error } = await supabaseAdmin
    .from('push_devices')
    .upsert({ token, user_id: userId, platform, last_seen_at: new Date().toISOString() }, { onConflict: 'token' });
  if (error) throw new Error(`Could not save the phone: ${error.message}`);
}

/** Forgets a phone, after sign-out or when FCM says the app is gone. */
export async function removePushDevices(tokens: string[]): Promise<void> {
  if (!tokens.length || !isSupabaseConfigured()) return;
  const { error } = await supabaseAdmin.from('push_devices').delete().in('token', tokens);
  if (error) console.error('[push] could not remove old phones:', error.message);
}

/** Every phone signed in to this account. */
export async function pushTokensFor(userId: string): Promise<string[]> {
  if (!isSupabaseConfigured()) return [];
  const { data, error } = await supabaseAdmin.from('push_devices').select('token').eq('user_id', userId);
  if (error) throw new Error(`Could not load the account's phones: ${error.message}`);
  return ((data || []) as Array<{ token: string }>).map((row) => row.token);
}

/**
 * Sends one notification to every phone of this account. Answers how many phones got it; phones
 * FCM no longer knows are removed on the way.
 */
export async function pushToUser(
  userId: string,
  message: PushMessage,
  sender: PushSender | null = pushSender(),
): Promise<number> {
  if (!sender) return 0;
  const tokens = await pushTokensFor(userId);
  const outcomes = await Promise.all(tokens.map((token) => sender.send(token, message)));
  await removePushDevices(tokens.filter((_, index) => outcomes[index] === 'gone'));
  return outcomes.filter((outcome) => outcome === 'sent').length;
}
