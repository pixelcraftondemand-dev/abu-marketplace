import { toSierraLeoneE164 } from './anbarrPay.js';

/**
 * A WhatsApp message or SMS to a seller about a new order, for sellers whose phone has no ABU app
 * notifications. Off until SELLER_ORDER_TEXTS names a channel and that channel's keys are set.
 *
 * - "whatsapp": Meta's WhatsApp Cloud API with an approved utility template. WhatsApp is what
 *   most sellers in Sierra Leone already use, and Meta's "Rest of Africa" utility rate is a
 *   fraction of a US cent per message.
 * - "sms": Twilio, sent from a word such as "ABU" instead of a number (Sierra Leone networks do
 *   not take replies or local numbers from Twilio, so the text is one-way).
 *
 * See docs/SELLER_ORDER_ALERTS.md for setting either up.
 */

export type TextChannel = 'whatsapp' | 'sms';

export interface OrderText {
  /** The seller's phone, as they typed it on their store form. */
  phone: string;
  trackingNumber: string;
  /** "2 × Solar panel, 1 × Lamp". */
  items: string;
  /** "SLE 3,050". */
  total: string;
}

export interface TextSender {
  channel: TextChannel;
  /** True once the provider accepted the message. Never throws. */
  send(text: OrderText): Promise<boolean>;
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
type Env = Record<string, string | undefined>;

const REQUEST_TIMEOUT_MS = 8_000;

async function post(fetcher: FetchLike, url: string, init: RequestInit, label: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetcher(url, { ...init, method: 'POST', signal: controller.signal });
    if (res.ok) return true;
    const detail = await res.text().catch(() => '');
    console.error(`[seller texts] ${label} refused the message (${res.status}): ${detail.slice(0, 300)}`);
    return false;
  } catch (err) {
    console.error(`[seller texts] could not reach ${label}:`, err instanceof Error ? err.message : err);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Text messages have a hard limit; long baskets are cut with "and more". */
export function shortItems(items: string, max = 80): string {
  return items.length <= max ? items : `${items.slice(0, max - 9).trimEnd()} and more`;
}

/** The SMS a seller reads. Plain ASCII so it fits in one or two message parts. */
export function smsBody(text: OrderText): string {
  return (
    `ABU Marketplace: new order ${text.trackingNumber}: ${shortItems(text.items).replace(/×/g, 'x')} (${text.total}). ` +
    'Open the ABU app or abumarketplace.shop to pack it.'
  );
}

export function whatsAppSender(
  { token, phoneNumberId, template, language, version }: { token: string; phoneNumberId: string; template: string; language: string; version: string },
  fetcher: FetchLike = fetch as FetchLike,
): TextSender {
  return {
    channel: 'whatsapp',
    async send(text) {
      const to = toSierraLeoneE164(text.phone);
      if (!to) return false;
      return post(
        fetcher,
        `https://graph.facebook.com/${version}/${encodeURIComponent(phoneNumberId)}/messages`,
        {
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: to.slice(1),
            type: 'template',
            template: {
              name: template,
              language: { code: language },
              // The template's body has three blanks: {{1}} order number, {{2}} items, {{3}} total.
              components: [
                {
                  type: 'body',
                  parameters: [text.trackingNumber, shortItems(text.items), text.total].map((value) => ({ type: 'text', text: value })),
                },
              ],
            },
          }),
        },
        'WhatsApp',
      );
    },
  };
}

export function twilioSmsSender(
  { accountSid, authToken, from }: { accountSid: string; authToken: string; from: string },
  fetcher: FetchLike = fetch as FetchLike,
): TextSender {
  return {
    channel: 'sms',
    async send(text) {
      const to = toSierraLeoneE164(text.phone);
      if (!to) return false;
      return post(
        fetcher,
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,
        {
          headers: {
            Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({ To: to, From: from, Body: smsBody(text) }).toString(),
        },
        'Twilio',
      );
    },
  };
}

/** The sender SELLER_ORDER_TEXTS asks for, or null while texts are off or not fully set up. */
export function textSenderFromEnv(env: Env = process.env, fetcher?: FetchLike): TextSender | null {
  const channel = String(env.SELLER_ORDER_TEXTS || 'off').trim().toLowerCase();
  if (channel === 'whatsapp') {
    const token = env.WHATSAPP_TOKEN?.trim();
    const phoneNumberId = env.WHATSAPP_PHONE_NUMBER_ID?.trim();
    if (!token || !phoneNumberId) {
      console.error('[seller texts] SELLER_ORDER_TEXTS is "whatsapp" but WHATSAPP_TOKEN or WHATSAPP_PHONE_NUMBER_ID is missing; texts are off');
      return null;
    }
    return whatsAppSender(
      {
        token,
        phoneNumberId,
        template: env.WHATSAPP_ORDER_TEMPLATE?.trim() || 'abu_new_order',
        language: env.WHATSAPP_TEMPLATE_LANGUAGE?.trim() || 'en',
        version: env.WHATSAPP_API_VERSION?.trim() || 'v26.0',
      },
      fetcher,
    );
  }
  if (channel === 'sms') {
    const accountSid = env.TWILIO_ACCOUNT_SID?.trim();
    const authToken = env.TWILIO_AUTH_TOKEN?.trim();
    if (!accountSid || !authToken) {
      console.error('[seller texts] SELLER_ORDER_TEXTS is "sms" but TWILIO_ACCOUNT_SID or TWILIO_AUTH_TOKEN is missing; texts are off');
      return null;
    }
    return twilioSmsSender({ accountSid, authToken, from: env.TWILIO_SMS_FROM?.trim() || 'ABU' }, fetcher);
  }
  return null;
}
