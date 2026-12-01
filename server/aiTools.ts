import { GoogleGenAI } from '@google/genai';
import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';
import { categorizeProduct } from '../src/lib/autoCategory.js';

/**
 * Paid AI tools for merchants: a product description writer and a product photo
 * generator, both behind the Abu Merchant Pro subscription.
 *
 * The subscription is enforced here, on the server, not in the browser: every AI route
 * checks the caller's entitlement before doing any work, so hiding a button is a
 * convenience and never the gate.
 */

export const PRO_PLAN = {
  id: 'merchant-pro',
  name: 'Abu Merchant Pro',
  priceSLE: 149,
  days: 30,
  perks: ['AI product descriptions', 'AI product photos'],
} as const;

export interface ProEntitlement {
  active: boolean;
  plan: string | null;
  activeUntil: string | null;
}

export interface ProPayment {
  provider: 'orange' | 'afrimoney';
  phone: string;
}

/** An AI failure the route can report with the right status and no stack trace. */
export class AiToolsError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 502, code = 'AI_UNAVAILABLE') {
    super(message);
    this.name = 'AiToolsError';
    this.status = status;
    this.code = code;
  }
}

/** When a subscription bought at `from` stops working. */
export function proUntil(from: number = Date.now()): string {
  return new Date(from + PRO_PLAN.days * 24 * 60 * 60 * 1000).toISOString();
}

/** True while an `active_until` stamp is still in the future. */
export function entitlementIsActive(
  activeUntil: string | null | undefined,
  now: number = Date.now(),
): boolean {
  if (!activeUntil) return false;
  const at = Date.parse(activeUntil);
  return Number.isFinite(at) && at > now;
}

const INACTIVE: ProEntitlement = { active: false, plan: null, activeUntil: null };

/** The owner's subscription, or an inactive entitlement when they have never paid. */
export async function readEntitlement(ownerId: string): Promise<ProEntitlement> {
  if (!isSupabaseConfigured()) return INACTIVE;
  const { data, error } = await supabaseAdmin
    .from('merchant_entitlements')
    .select('plan, active_until')
    .eq('owner_id', ownerId)
    .maybeSingle();
  if (error) {
    // Never unlock on a read failure: a paying merchant sees the paywall again rather
    // than the marketplace giving the tools away.
    console.error('[ai] could not read entitlement:', error.message);
    return INACTIVE;
  }
  if (!data) return INACTIVE;

  const activeUntil = (data.active_until as string | null) ?? null;
  return {
    active: entitlementIsActive(activeUntil),
    plan: (data.plan as string | null) ?? null,
    activeUntil,
  };
}

/**
 * Records a successful payment and starts (or extends) the plan.
 *
 * `payment` is written for support, not for credit: the gateway is the only thing that
 * may call this after it has collected money.
 */
export async function activatePro(
  ownerId: string,
  payment: { provider: string; reference: string; phone: string },
): Promise<ProEntitlement> {
  if (!isSupabaseConfigured()) {
    throw new AiToolsError('Subscriptions are not available on this deployment.', 503, 'SUPABASE_NOT_CONFIGURED');
  }
  const activeUntil = proUntil();
  const { error } = await supabaseAdmin.from('merchant_entitlements').upsert(
    {
      owner_id: ownerId,
      plan: PRO_PLAN.id,
      active_until: activeUntil,
      payment_provider: payment.provider,
      payment_reference: payment.reference,
      payment_phone: payment.phone,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'owner_id' },
  );
  if (error) {
    console.error('[ai] could not activate the plan:', error.message);
    throw new AiToolsError('The payment went through but the plan could not be saved. Please contact support.', 503, 'ENTITLEMENT_SAVE_FAILED');
  }
  return { active: true, plan: PRO_PLAN.id, activeUntil };
}

export interface DescriptionInput {
  title: string;
  category?: string;
  notes?: string;
}

/**
 * The prompt sent to Gemini. Kept separate and pure so the guardrails can be tested
 * without a network call: no invented certifications, prices, warranties or stock.
 */
export function buildDescriptionPrompt(input: DescriptionInput): string {
  const category = categorizeProduct({ category: input.category, title: input.title, description: input.notes });
  return [
    'Write a product description for a marketplace in Sierra Leone.',
    `Product name: ${input.title.trim()}`,
    `Category: ${category}`,
    input.notes?.trim() ? `Seller notes: ${input.notes.trim()}` : '',
    '',
    'Rules:',
    '- 2 short paragraphs, at most 90 words in total.',
    '- Plain, confident English a shopper can scan on a phone.',
    '- Mention only what the seller stated. Never invent a brand, model number, warranty,',
    '  certification, price, stock level or delivery promise.',
    '- No markdown, no headings, no emoji, no quotation marks around the whole answer.',
  ]
    .filter(Boolean)
    .join('\n');
}

export interface ImageInput {
  title: string;
  category?: string;
}

/** The image prompt: a clean catalogue photo, never a poster with text on it. */
export function buildImagePrompt(input: ImageInput): string {
  const category = categorizeProduct({ category: input.category, title: input.title });
  return [
    `Studio product photograph of ${input.title.trim()}.`,
    `It is a ${category} product sold on an online marketplace in Sierra Leone.`,
    'One product, centred, whole product visible, soft neutral background, even daylight,',
    'sharp focus, realistic materials, catalogue style. No people, no text, no logos,',
    'no watermarks, no price tags, no collage.',
  ].join(' ');
}

function gemini(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AiToolsError('AI tools are not configured on this deployment.', 503, 'AI_NOT_CONFIGURED');
  }
  return new GoogleGenAI({ apiKey });
}

/** Writes one description. Returns plain text, already trimmed to one clean block. */
export async function generateDescription(input: DescriptionInput): Promise<string> {
  const title = input.title.trim().slice(0, 200);
  if (!title) throw new AiToolsError('Add a product name first.', 400, 'MISSING_TITLE');

  try {
    const response = await gemini().models.generateContent({
      model: process.env.GEMINI_TEXT_MODEL?.trim() || 'gemini-3.1-flash-lite',
      contents: buildDescriptionPrompt({ ...input, title }),
      config: { temperature: 0.6, maxOutputTokens: 400 },
    });
    const text = (response.text ?? '')
      .replace(/^#+\s*/gm, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1200);
    if (!text) throw new AiToolsError('The AI returned an empty description. Try again.', 502, 'AI_EMPTY');
    return text;
  } catch (error) {
    if (error instanceof AiToolsError) throw error;
    console.error('[ai] description failed:', error instanceof Error ? error.message : error);
    throw new AiToolsError('The description writer is unavailable right now. Please try again.', 502, 'AI_UNAVAILABLE');
  }
}

/** Generates one product photo and returns it as a data URL the browser can preview. */
export async function generateProductImage(input: ImageInput): Promise<{ dataUrl: string }> {
  const title = input.title.trim().slice(0, 200);
  if (!title) throw new AiToolsError('Add a product name first.', 400, 'MISSING_TITLE');

  try {
    const response = await gemini().models.generateContent({
      model: process.env.GEMINI_IMAGE_MODEL?.trim() || 'gemini-2.5-flash-image',
      contents: buildImagePrompt({ ...input, title }),
      config: { responseModalities: ['IMAGE'] },
    });
    const parts = response.candidates?.[0]?.content?.parts ?? [];
    const image = parts.find((part) => part.inlineData?.data);
    if (!image?.inlineData?.data) {
      throw new AiToolsError('The AI did not return a photo. Try a more specific product name.', 502, 'AI_NO_IMAGE');
    }
    const mimeType = image.inlineData.mimeType || 'image/png';
    return { dataUrl: `data:${mimeType};base64,${image.inlineData.data}` };
  } catch (error) {
    if (error instanceof AiToolsError) throw error;
    console.error('[ai] image failed:', error instanceof Error ? error.message : error);
    throw new AiToolsError('The photo generator is unavailable right now. Please try again.', 502, 'AI_UNAVAILABLE');
  }
}
