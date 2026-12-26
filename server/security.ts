import type { Express, Request, Response, NextFunction } from 'express';
import { getClerkKeys } from './clerkKeys.js';

// ----------------------------------------------------
// Consistent hardening layer shared by every route:
// - Security headers incl. CSP / HSTS (HTTPS is terminated at the proxy)
// - Origin check so browsers cannot be tricked into cross-site state changes
// - A compact per-IP rate limiter (the in-memory one server.ts used to expose)
// - Input sanitizers used to normalise every user-controlled field
// ----------------------------------------------------

const BLOCKED_CONTROL_CHARS = /[\u0000-\u001F\u007F\u2028\u2029]/g;
const ZERO_WIDTH = /[\u200B-\u200D\uFEFF]/g;
const HTML_TAGS = /<\/?[a-z][^>]*>/gi;

export function sanitizeText(value: unknown, max = 200): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(BLOCKED_CONTROL_CHARS, '')
    .replace(ZERO_WIDTH, '')
    .replace(HTML_TAGS, '')
    .trim()
    .slice(0, max);
}

export function sanitizeLongText(value: unknown, max = 2000): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(BLOCKED_CONTROL_CHARS, '')
    .replace(ZERO_WIDTH, '')
    .trim()
    .slice(0, max);
}

export function sanitizePhone(value: unknown, max = 24): string {
  if (typeof value !== 'string') return '';
  const cleaned = value.replace(/[^\d+ ()-]/g, '').trim();
  return cleaned.slice(0, max);
}

/** Only allow locally-served product/asset paths, or well-behaved https media URLs. */
export function sanitizeImageAsset(value: unknown, fallback: string): string {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  const v = value.trim();
  if (/^\/(products|images|src\/assets)\/[\w./-]+\.(jpg|jpeg|png|webp|svg)$/i.test(v)) return v;
  if (/^https:\/\/[\w.-]+\/[\w./-]+$/i.test(v) && v.length <= 400) return v;
  return fallback;
}

export function sanitizeNumber(value: unknown, fallback: number, max = 10_000_000): number {
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return fallback;
  return Math.min(n, max);
}

/** Picks a safe list of keys out of an arbitrary JSON body (prevents mass assignment). */
export function pickAllowed<T extends Record<string, any>>(body: any, keys: readonly string[]): T {
  const out: Record<string, any> = {};
  if (body && typeof body === 'object') {
    for (const key of keys) {
      if (body[key] !== undefined) out[key] = body[key];
    }
  }
  return out as T;
}

// ----------------------------------------------------
// Rate limiting
// ----------------------------------------------------

const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const MAX_RATE_LIMIT_ENTRIES = 10_000;

// Prune expired entries occasionally so long-running processes stay bounded.
const PRUNE_INTERVAL_MS = 5 * 60 * 1000;
let lastPrune = Date.now();
function pruneExpired(now: number) {
  if (now - lastPrune < PRUNE_INTERVAL_MS) return;
  lastPrune = now;
  for (const [key, entry] of rateLimitMap) {
    if (now > entry.resetAt) rateLimitMap.delete(key);
  }
}

export function clientIp(req: Request): string {
  // Express derives this using the configured trusted-proxy count. Do not trust
  // the raw forwarded header, which clients can spoof when sent directly.
  return req.ip || req.socket.remoteAddress || 'unknown';
}

/**
 * Applies a fixed-window limit for `identity` (typically ip:route or user:route).
 * Returns false and sends a 429 response when the caller is over their budget.
 */
/**
 * `scope: 'route'` counts every call to the route together, whatever its path parameter.
 * Use it where the parameter is the thing being guessed (a tracking code), since a
 * per-path count would hand every guess a fresh allowance.
 */
export function rateLimit(
  req: Request,
  res: Response,
  routeKey: string,
  max: number,
  windowMs: number,
  scope: 'path' | 'route' = 'path',
): boolean {
  const now = Date.now();
  pruneExpired(now);
  const where = scope === 'route' ? '*' : req.originalUrl.split('?')[0];
  const key = `${where}|${routeKey}|${clientIp(req)}`;
  const entry = rateLimitMap.get(key);
  if (!entry || now > entry.resetAt) {
    if (rateLimitMap.size >= MAX_RATE_LIMIT_ENTRIES) {
      const oldestKey = rateLimitMap.keys().next().value;
      if (oldestKey) rateLimitMap.delete(oldestKey);
    }
    rateLimitMap.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= max) {
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({ success: false, error: 'Too many requests. Please slow down and try again shortly.' });
    return false;
  }
  entry.count += 1;
  return true;
}

// ----------------------------------------------------
// Security headers & CSRF-style origin enforcement
// ----------------------------------------------------

const clerkOrigin = (() => {
  // The same keys the browser build uses, so the CSP always allows the instance
  // this deployment actually ships.
  const { publishableKey } = getClerkKeys();
  const encodedFrontendApi = publishableKey.match(/^pk_(?:test|live)_(.+)$/)?.[1];
  if (!encodedFrontendApi) return '';

  const frontendApi = Buffer.from(encodedFrontendApi, 'base64').toString('utf8').replace(/\$$/, '');
  return /^[a-z0-9.-]+$/i.test(frontendApi) ? ` https://${frontendApi}` : '';
})();

// Clerk renders its bot-protection challenge through Cloudflare Turnstile and its
// abuse/fraud checks on protect.clerk.com subdomains. Both must be reachable or a
// sign-in never finishes: the form submits, the challenge cannot load, and the
// visitor is left on the sign-in screen. See Clerk's CSP guide for the full list.
const CLERK_PROTECT_ORIGIN = 'https://*.protect.clerk.com';
const CLOUDFLARE_TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com';

/**
 * Vite's dev client opens its HMR socket straight from the page. In development that
 * socket is not covered by 'self' (it may use ws:// or a different port), so without
 * these entries the browser blocks it and hot reload silently stops working.
 * Production builds never load the dev client, so the extra origins stay out of it.
 */
const devConnectOrigins = process.env.NODE_ENV === 'production'
  ? ''
  : ' http://localhost:* ws://localhost:* wss://localhost:* http://127.0.0.1:* ws://127.0.0.1:* wss://127.0.0.1:*';

/**
 * Anbarr Pay's checkout is shown inside ABU's checkout (server/anbarrPay.ts, ANBARR_PAY_EMBED_ORIGIN).
 * Only Anbarr Pay's own origin may be framed, and only when that embedded checkout is switched on.
 */
const anbarrFrameOrigin = (() => {
  if (!process.env.ANBARR_PAY_EMBED_ORIGIN?.trim()) return '';
  try {
    const url = new URL(String(process.env.ANBARR_PAY_BASE_URL || '').trim());
    return url.protocol === 'https:' || url.hostname === 'localhost' ? ` ${url.origin}` : '';
  } catch {
    return '';
  }
})();

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  // Vite injects inline bootstraps; Clerk, fonts, and Google endpoints are documented needs.
  `script-src 'self' 'unsafe-inline' https://accounts.google.com ${CLERK_PROTECT_ORIGIN} ${CLOUDFLARE_TURNSTILE_ORIGIN}${clerkOrigin}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  `font-src 'self' data: https://fonts.gstatic.com${clerkOrigin}`,
  "img-src 'self' data: blob: https://api.dicebear.com https:",
  "worker-src 'self' blob:",
  // protect.clerk.com is served on non-443 ports, so the trailing ':*' is required.
  `connect-src 'self' https://*.supabase.co wss://*.supabase.co https://www.googleapis.com https://fonts.googleapis.com https://api.dicebear.com https://api.abumarketplace.shop wss://*.loca.lt https://*.run.app ${CLERK_PROTECT_ORIGIN}:* ${CLOUDFLARE_TURNSTILE_ORIGIN}${clerkOrigin}${devConnectOrigins}`,
  `frame-src 'self' https://accounts.google.com ${CLERK_PROTECT_ORIGIN} ${CLOUDFLARE_TURNSTILE_ORIGIN}${clerkOrigin}${anbarrFrameOrigin}`,
  `form-action 'self'${clerkOrigin}`,
  "frame-ancestors 'self'",
  'base-uri \'self\'',
  'object-src \'none\'',
].join('; ');

/**
 * Browsers attach `Origin` to every state-changing request originating from a page.
 * If the origin does not match the deployment host, reject: classic CSRF defence in
 * depth (Authorization-header auth already keeps tokens out of auto-attached cookies).
 */
function isAllowedOrigin(req: Request): boolean {
  const origin = req.headers.origin as string | undefined;
  if (!origin) return true; // Non-browser clients (curl, server-to-server) send no Origin.

  // The host the deployment identifies as (proxy header wins when present).
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (!host) return true;
  try {
    const originHost = new URL(origin).host;
    return originHost === host || originHost.endsWith(`.${host}`);
  } catch {
    return false;
  }
}

/** Words that only appear in a message when an internal fault has leaked into it. */
const INTERNAL_WORDING =
  /supabase|postgres|\bpgrst|\brelation "|\bcolumn\b|\bconstraint\b|\bviolates\b|row-level|schema cache|clerk|imagekit|\bjwt\b|_KEY\b|_SECRET\b|\bsecret key|ECONN|ENOTFOUND|ETIMEDOUT|fetch failed|\bundefined\b|is not a function|unexpected token/i;

/** The message a visitor may see: their own mistake explained, never the machinery. */
export function publicErrorText(message: string): string {
  return INTERNAL_WORDING.test(message) ? 'Something went wrong. Please try again.' : message;
}

export function applySecurity(app: Express): void {
  // One place to keep internal faults out of every reply, including routes added later.
  app.use((_req: Request, res: Response, next: NextFunction) => {
    const send = res.json.bind(res);
    res.json = (body?: any) => {
      if (body && typeof body === 'object' && typeof body.error === 'string') {
        const error = publicErrorText(body.error);
        if (error !== body.error) {
          console.error('[api] kept an internal message out of a reply:', body.error);
          return send({ ...body, error });
        }
      }
      return send(body);
    };
    next();
  });

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self), payment=()');
    res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    // HSTS only makes sense for https deployments; harmless behind a TLS proxy.
    if (
      process.env.NODE_ENV === 'production' ||
      req.headers['x-forwarded-proto'] === 'https'
    ) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      req.method !== 'GET' &&
      req.method !== 'HEAD' &&
      req.method !== 'OPTIONS' &&
      req.originalUrl.startsWith('/api') &&
      !isAllowedOrigin(req)
    ) {
      return res.status(403).json({ success: false, error: 'Cross-site request rejected' });
    }
    next();
  });

  // In production require https at the edge; redirect accidental http requests.
  if (process.env.NODE_ENV === 'production' && !process.env.VERCEL) {
    app.use((req: Request, res: Response, next: NextFunction) => {
      const proto = req.headers['x-forwarded-proto'];
      if (proto && proto !== 'https' && req.method === 'GET') {
        const host = req.headers['x-forwarded-host'] || req.headers.host;
        return res.redirect(308, `https://${host}${req.originalUrl}`);
      }
      next();
    });
  }
}
