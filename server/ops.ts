import type { NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * ABU's operations watch: four automated units that look at every API request as it is
 * answered, raise alerts for an admin, and shut out an address that is plainly attacking.
 * A money check runs at most every 15 minutes while people use the app, and once a day
 * from the cron, so nothing goes unwatched for long.
 *
 * Everything here stays on the server. Unit names, what they look for, thresholds and
 * advice reach a browser only through the admin-only routes, never the public app.
 */

export type OpsUnit = 'perimeter' | 'sessions' | 'fraud' | 'money' | 'deliveries';
export type OpsSeverity = 'low' | 'medium' | 'high' | 'critical';
export type SignalKind =
  | 'probe'
  | 'hostile'
  | 'cross_site'
  | 'forged_token'
  | 'admin_probe'
  | 'rate_limited'
  | 'key_guess'
  | 'bad_webhook'
  | 'order'
  | 'cancel'
  | 'blocked';

export const OPS_UNITS: Record<OpsUnit, { name: string; watches: string }> = {
  perimeter: { name: 'Perimeter Patrol', watches: 'Scanning for weak spots, attack text and request floods' },
  sessions: { name: 'Session Guard', watches: 'Forged sign-ins and customer accounts trying admin pages' },
  fraud: { name: 'Fraud Watch', watches: 'Bursts of orders or cancellations and guessed delivery keys' },
  money: { name: 'Money Controller', watches: 'Stuck or failing payments and fake payment confirmations' },
  deliveries: { name: 'Delivery Watch', watches: 'Parcels that have been with a rider too long' },
};

/** What each kind of signal is called in the operations center's activity list. */
export const SIGNAL_LABELS: Record<SignalKind, string> = {
  probe: 'Scans for hidden pages',
  hostile: 'Attack text refused',
  cross_site: 'Requests from other sites refused',
  forged_token: 'Forged sign-ins refused',
  admin_probe: 'Admin pages tried by non-admins',
  rate_limited: 'Floods slowed down',
  key_guess: 'Delivery-key guessing stopped',
  bad_webhook: 'Fake payment confirmations refused',
  order: 'Orders placed',
  cancel: 'Orders cancelled',
  blocked: 'Addresses shut out',
};

interface Rule {
  id: string;
  unit: OpsUnit;
  kind: SignalKind;
  windowMin: number;
  threshold: number;
  severity: OpsSeverity;
  /** Shut the address out for this long (first time; repeats last longer). */
  blockMin?: number;
  title: string;
  advice: string;
}

/** Highest threshold first for each kind, so the strongest matching rule fires. */
const RULES: Rule[] = [
  {
    id: 'scan',
    unit: 'perimeter',
    kind: 'probe',
    windowMin: 10,
    threshold: 6,
    severity: 'high',
    blockMin: 60,
    title: 'Someone is scanning the app for weak spots',
    advice: 'The address was shut out automatically. Unblock it only if this was your own testing.',
  },
  {
    id: 'attack-text-repeat',
    unit: 'perimeter',
    kind: 'hostile',
    windowMin: 10,
    threshold: 3,
    severity: 'critical',
    blockMin: 24 * 60,
    title: 'Repeated attack text sent to the app',
    advice: 'Every request was refused and the address is shut out for a day. Nothing to do unless it comes back from new addresses.',
  },
  {
    id: 'attack-text',
    unit: 'perimeter',
    kind: 'hostile',
    windowMin: 10,
    threshold: 1,
    severity: 'medium',
    title: 'Attack text sent to the app',
    advice: 'The request was refused. A repeat shuts the address out automatically.',
  },
  {
    id: 'flood-heavy',
    unit: 'perimeter',
    kind: 'rate_limited',
    windowMin: 10,
    threshold: 120,
    severity: 'high',
    blockMin: 30,
    title: 'Heavy request flood',
    advice: 'The address was shut out for a while. If it is a busy shared network, unblock it.',
  },
  {
    id: 'flood',
    unit: 'perimeter',
    kind: 'rate_limited',
    windowMin: 10,
    threshold: 40,
    severity: 'medium',
    title: 'One address is sending far too many requests',
    advice: 'Requests are being slowed down. It is shut out if it keeps going.',
  },
  {
    id: 'cross-site',
    unit: 'perimeter',
    kind: 'cross_site',
    windowMin: 10,
    threshold: 10,
    severity: 'medium',
    title: 'Another website is trying to act for signed-in shoppers',
    advice: 'All of these were refused. Check where the traffic came from if it continues.',
  },
  {
    id: 'forged-sign-in',
    unit: 'sessions',
    kind: 'forged_token',
    windowMin: 10,
    threshold: 10,
    severity: 'high',
    blockMin: 60,
    title: 'Forged sign-ins from one address',
    advice: 'None got in. The address was shut out automatically.',
  },
  {
    id: 'admin-probe',
    unit: 'sessions',
    kind: 'admin_probe',
    windowMin: 60,
    threshold: 3,
    severity: 'high',
    title: 'A customer account keeps trying admin pages',
    advice: 'Access was refused each time. If you do not know why, look at which account is signed in from that address.',
  },
  {
    id: 'delivery-key-guess',
    unit: 'fraud',
    kind: 'key_guess',
    windowMin: 60,
    threshold: 1,
    severity: 'high',
    blockMin: 60,
    title: 'Someone is guessing delivery keys',
    advice: 'The guesses were stopped and the address shut out. A parcel may be at risk: check deliveries in progress.',
  },
  {
    id: 'order-burst',
    unit: 'fraud',
    kind: 'order',
    windowMin: 60,
    threshold: 15,
    severity: 'medium',
    title: 'Many orders from one address in an hour',
    advice: 'Look at the latest orders before they are packed. Shared networks can explain it.',
  },
  {
    id: 'cancel-burst',
    unit: 'fraud',
    kind: 'cancel',
    windowMin: 24 * 60,
    threshold: 6,
    severity: 'medium',
    title: 'Many cancelled orders from one address',
    advice: 'Check whether sellers are being made to pack goods for orders that never go through.',
  },
  {
    id: 'fake-payment',
    unit: 'money',
    kind: 'bad_webhook',
    windowMin: 60,
    threshold: 3,
    severity: 'critical',
    title: 'Fake payment confirmations',
    advice: 'No payment was changed. If Anbarr Pay itself is failing, make sure the webhook secret matches in both apps.',
  },
];

const HOSTILE_TEXT = [
  /\bunion\b[\s\S]{0,40}\bselect\b/i,
  /'\s*or\s+'?\d+'?\s*=\s*'?\d/i,
  /;\s*(drop|truncate|alter)\s+table/i,
  /\b(sleep|benchmark|pg_sleep)\s*\(\s*\d+/i,
  /<\s*script\b/i,
  /\bjavascript\s*:/i,
  /\bon(error|load)\s*=/i,
  /\.\.[/\\]/,
  /\$\{\s*jndi\s*:/i,
  /\/etc\/(passwd|shadow)/i,
  /<\?php/i,
  /\bxp_cmdshell\b/i,
];

const SCANNER_PATH = /(\/\.(env|git|aws|ssh)\b|wp-(admin|login|content|includes)|\.php\b|phpmyadmin|\/actuator\b|cgi-bin|\/server-status|\/\.well-known\/security\.txt\.php)/i;

const FORGED_CODES = new Set(['signature-mismatch', 'malformed-token', 'azp-mismatch', 'invalid-token']);

/** One answered request, as much of it as the watch needs. */
export interface Seen {
  method: string;
  path: string;
  query: string;
  status: number;
  /** False when no route matched (an unknown address under /api). */
  matchedRoute: boolean;
  ip: string;
  authCode: string | null;
  bodyText: string;
}

const decoded = (text: string) => {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
};

/** What a request tells the watch. Pure, so the rules can be tested without a database. */
export function signalsFor(seen: Seen): SignalKind[] {
  if (!seen.path.startsWith('/api')) return [];
  const out: SignalKind[] = [];
  const address = decoded(`${seen.path}?${seen.query}`);
  if (HOSTILE_TEXT.some((pattern) => pattern.test(address) || pattern.test(seen.bodyText))) out.push('hostile');
  if (SCANNER_PATH.test(address) || (seen.status === 404 && !seen.matchedRoute)) out.push('probe');
  if (seen.status === 403 && !seen.matchedRoute) out.push('cross_site');
  if (seen.status === 401 && seen.authCode && FORGED_CODES.has(seen.authCode)) out.push('forged_token');
  if (seen.status === 403 && seen.matchedRoute && seen.path.startsWith('/api/admin')) out.push('admin_probe');
  if (seen.status === 429) out.push(/\/verify-delivery-key$/.test(seen.path) ? 'key_guess' : 'rate_limited');
  if (seen.status === 401 && seen.path === '/api/payments/anbarr/webhook') out.push('bad_webhook');
  if (seen.method === 'POST' && seen.path === '/api/orders' && seen.status === 201) out.push('order');
  if (seen.method === 'POST' && /^\/api\/orders\/[^/]+\/cancel$/.test(seen.path) && seen.status === 200) {
    out.push('cancel');
  }
  return out;
}

export interface OpsAlert {
  id: string;
  unit: OpsUnit;
  rule: string;
  severity: OpsSeverity;
  title: string;
  detail: string;
  advice: string;
  subject: string;
  status: 'open' | 'closed';
  hits: number;
  first_at: string;
  last_at: string;
  closed_at: string | null;
  closed_by: string | null;
  note: string | null;
}

export interface OpsBlock {
  ip: string;
  reason: string;
  until: string;
  created_by: string;
  created_at: string;
}

export interface OpsAction {
  admin: string;
  action: string;
  target: string | null;
  detail: string;
  created_at: string;
}

export interface NewAlert {
  unit: OpsUnit;
  rule: string;
  severity: OpsSeverity;
  title: string;
  detail: string;
  advice: string;
  subject: string;
}

/** Where the watch keeps its records. Supabase in production, memory in tests. */
export interface OpsStore {
  addSignal(kind: SignalKind, ip: string, path: string): Promise<void>;
  countSignals(kind: SignalKind, ip: string, sinceIso: string): Promise<number>;
  signalKindsSince(sinceIso: string): Promise<SignalKind[]>;
  /** Opens an alert, or adds a hit to the open one with the same rule and subject. */
  raiseAlert(alert: NewAlert, nowIso: string): Promise<{ alert: OpsAlert; isNew: boolean }>;
  listAlerts(): Promise<OpsAlert[]>;
  closeAlert(id: string, by: string, note: string, nowIso: string): Promise<OpsAlert | null>;
  activeBlocks(nowIso: string): Promise<OpsBlock[]>;
  block(ip: string, untilIso: string, reason: string, by: string, nowIso: string): Promise<void>;
  unblock(ip: string, nowIso: string): Promise<boolean>;
  logAction(admin: string, action: string, target: string | null, detail: string): Promise<void>;
  listActions(limit: number): Promise<OpsAction[]>;
  getState(key: string): Promise<string | null>;
  setState(key: string, value: string): Promise<void>;
  stuckPayments(beforeIso: string): Promise<number>;
  failedPayments(sinceIso: string): Promise<number>;
  forget(beforeIso: string): Promise<void>;
}

const SEVERITY_RANK: Record<OpsSeverity, number> = { low: 0, medium: 1, high: 2, critical: 3 };
const SWEEP_EVERY_MS = 15 * 60 * 1000;
const BLOCK_CACHE_MS = 30 * 1000;
const MAX_BLOCK_MIN = 7 * 24 * 60;
/** Per address and minute: writes beyond this are counted in memory, not stored. */
const MAX_WRITES_PER_MIN = 30;
/** Never shut out these: payment provider callbacks and the admin's own controls. */
const NEVER_BLOCK_PATHS = [/^\/api\/payments\/anbarr\/webhook$/, /^\/api\/cron\//, /^\/api\/admin\/ops(\/|$)/];

export interface OpsOptions {
  store: OpsStore;
  /** Told about every new high or critical alert, e.g. to email the owner. */
  notify?: (alert: OpsAlert) => Promise<unknown>;
  /** Addresses that are never shut out (comma-separated OPS_ALLOW_IPS). */
  allowIps?: string[];
  now?: () => number;
}

export function createOps({ store, notify, allowIps = [], now = Date.now }: OpsOptions) {
  const allowed = new Set(allowIps.map((ip) => ip.trim()).filter(Boolean));
  let blockCache: { at: number; until: Map<string, number> } | null = null;
  const writes = new Map<string, { minute: number; count: number }>();
  let lastSweepAt = 0;
  let sweeping: Promise<unknown> | null = null;

  const iso = (ms: number) => new Date(ms).toISOString();

  async function blockedUntil(ip: string): Promise<number> {
    const t = now();
    if (!blockCache || t - blockCache.at > BLOCK_CACHE_MS) {
      const blocks = await store.activeBlocks(iso(t));
      blockCache = { at: t, until: new Map(blocks.map((b) => [b.ip, Date.parse(b.until)])) };
    }
    return blockCache.until.get(ip) || 0;
  }

  function mayWrite(ip: string): boolean {
    const minute = Math.floor(now() / 60000);
    const entry = writes.get(ip);
    if (!entry || entry.minute !== minute) {
      if (writes.size > 5000) writes.clear();
      writes.set(ip, { minute, count: 1 });
      return true;
    }
    entry.count += 1;
    return entry.count <= MAX_WRITES_PER_MIN;
  }

  async function shutOut(ip: string, rule: Rule): Promise<void> {
    if (!rule.blockMin || allowed.has(ip) || ip === 'unknown') return;
    const t = now();
    if ((await blockedUntil(ip)) > t) return;
    // Each repeat within a day lasts four times longer, up to a week.
    const repeats = await store.countSignals('blocked', ip, iso(t - 24 * 60 * 60 * 1000));
    const minutes = Math.min(rule.blockMin * 4 ** repeats, MAX_BLOCK_MIN);
    const until = t + minutes * 60 * 1000;
    await store.block(ip, iso(until), rule.title, 'automatic', iso(t));
    await store.addSignal('blocked', ip, '');
    blockCache?.until.set(ip, until);
  }

  async function raise(rule: Rule, subject: string, count: number): Promise<void> {
    const { alert, isNew } = await store.raiseAlert(
      {
        unit: rule.unit,
        rule: rule.id,
        severity: rule.severity,
        title: rule.title,
        detail: `${count} in the last ${rule.windowMin >= 60 ? `${rule.windowMin / 60} hour(s)` : `${rule.windowMin} minutes`} from ${subject}.`,
        advice: rule.advice,
        subject,
      },
      iso(now()),
    );
    if (isNew && notify && SEVERITY_RANK[alert.severity] >= SEVERITY_RANK.high) await notify(alert);
  }

  /** Records what one answered request showed and acts on it. */
  async function observe(seen: Seen): Promise<void> {
    const kinds = signalsFor(seen);
    if (!kinds.length || allowed.has(seen.ip) || !mayWrite(seen.ip)) return;
    for (const kind of kinds) {
      await store.addSignal(kind, seen.ip, seen.path.slice(0, 200));
      const t = now();
      for (const rule of RULES.filter((r) => r.kind === kind)) {
        const count =
          rule.threshold === 1 ? 1 : await store.countSignals(kind, seen.ip, iso(t - rule.windowMin * 60 * 1000));
        if (count < rule.threshold) continue;
        await raise(rule, seen.ip, count);
        await shutOut(seen.ip, rule);
        break;
      }
    }
  }

  /** The money check and housekeeping. Safe to call often: it runs at most every 15 minutes. */
  async function sweep(force = false): Promise<{ ran: boolean }> {
    const t = now();
    if (!force && t - lastSweepAt < SWEEP_EVERY_MS) return { ran: false };
    lastSweepAt = t;
    const stored = Date.parse((await store.getState('last_sweep')) || '') || 0;
    if (!force && t - stored < SWEEP_EVERY_MS) {
      lastSweepAt = stored;
      return { ran: false };
    }
    await store.setState('last_sweep', iso(t));

    const stuck = await store.stuckPayments(iso(t - 30 * 60 * 1000));
    if (stuck > 0) {
      await raise(
        {
          id: 'payment-stuck',
          unit: 'money',
          kind: 'order',
          windowMin: 30,
          threshold: 1,
          severity: stuck >= 5 ? 'high' : 'medium',
          title: 'Payments stuck in processing',
          advice: 'Check these orders in Anbarr Pay. The buyer may have paid without the order knowing.',
        },
        'payments',
        stuck,
      );
    }
    const failed = await store.failedPayments(iso(t - 60 * 60 * 1000));
    if (failed >= 5) {
      await raise(
        {
          id: 'payment-failures',
          unit: 'money',
          kind: 'order',
          windowMin: 60,
          threshold: 5,
          severity: failed >= 15 ? 'high' : 'medium',
          title: 'Many failed payments in the last hour',
          advice: 'Mobile money may be down, or someone is testing stolen numbers. Look at the failed payments.',
        },
        'payments',
        failed,
      );
    }
    await store.forget(iso(t - 30 * 24 * 60 * 60 * 1000));
    return { ran: true };
  }

  /** Runs the sweep after the reply when it is due; never delays a shopper. */
  function sweepSoon(defer: (work: Promise<unknown>) => void): void {
    if (sweeping || now() - lastSweepAt < SWEEP_EVERY_MS) return;
    sweeping = sweep().finally(() => {
      sweeping = null;
    });
    defer(sweeping);
  }

  /**
   * Express middleware: refuses a shut-out address and watches every answered /api request.
   * `defer` keeps background work alive after the reply (Vercel's waitUntil).
   */
  function middleware(defer: (work: Promise<unknown>, label: string) => void, authCode: (req: Request) => string | null): RequestHandler {
    return async (req: Request, res: Response, next: NextFunction) => {
      if (!req.path.startsWith('/api')) return next();
      const ip = req.ip || req.socket.remoteAddress || 'unknown';
      const exempt = allowed.has(ip) || NEVER_BLOCK_PATHS.some((pattern) => pattern.test(req.path));
      if (!exempt) {
        try {
          if ((await blockedUntil(ip)) > now()) {
            return res.status(403).json({ success: false, error: 'Please try again later.' });
          }
        } catch {
          // If the records cannot be read, serve the request rather than shut everyone out.
        }
      }

      const end = res.end.bind(res) as (...args: unknown[]) => Response;
      res.end = ((...args: unknown[]) => {
        try {
          const seen: Seen = {
            method: req.method,
            path: req.path,
            query: req.originalUrl.split('?')[1] || '',
            status: res.statusCode,
            matchedRoute: Boolean(req.route),
            ip,
            authCode: authCode(req),
            bodyText: req.body && typeof req.body === 'object' ? JSON.stringify(req.body).slice(0, 20000) : '',
          };
          if (signalsFor(seen).length) defer(observe(seen), 'operations watch');
          sweepSoon((work) => defer(work, 'operations sweep'));
        } catch (err) {
          console.error('[ops] could not watch a request:', err instanceof Error ? err.message : err);
        }
        return end(...args);
      }) as typeof res.end;
      next();
    };
  }

  /** Everything the operations center shows. Admin-only. */
  async function overview() {
    const t = now();
    const [alerts, blocks, actions, kinds, lastSweep] = await Promise.all([
      store.listAlerts(),
      store.activeBlocks(iso(t)),
      store.listActions(25),
      store.signalKindsSince(iso(t - 24 * 60 * 60 * 1000)),
      store.getState('last_sweep'),
    ]);
    const unitOf = (kind: SignalKind) => RULES.find((rule) => rule.kind === kind)?.unit;
    const counts = new Map<SignalKind, number>();
    for (const kind of kinds) counts.set(kind, (counts.get(kind) || 0) + 1);
    const open = alerts.filter((alert) => alert.status === 'open');
    const bySeverity = (a: OpsAlert, b: OpsAlert) =>
      SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.last_at.localeCompare(a.last_at);

    return {
      lastCheckAt: lastSweep,
      schedule: 'Every request is watched as it happens. Payments are checked every 15 minutes while the app is in use, and once a day.',
      totals: {
        openAlerts: open.length,
        urgent: open.filter((alert) => SEVERITY_RANK[alert.severity] >= SEVERITY_RANK.high).length,
        blockedNow: blocks.length,
        refused24h: kinds.filter((kind) => kind !== 'order' && kind !== 'cancel').length,
      },
      units: (Object.keys(OPS_UNITS) as OpsUnit[]).map((id) => ({
        id,
        ...OPS_UNITS[id],
        openAlerts: open.filter((alert) => alert.unit === id).length,
        seen24h: kinds.filter((kind) => unitOf(kind) === id).length,
      })),
      activity: [...counts.entries()]
        .map(([kind, count]) => ({ label: SIGNAL_LABELS[kind], count }))
        .sort((a, b) => b.count - a.count),
      alerts: [
        ...open.sort(bySeverity),
        ...alerts
          .filter((alert) => alert.status === 'closed')
          .sort((a, b) => (b.closed_at || '').localeCompare(a.closed_at || ''))
          .slice(0, 15),
      ].map((alert) => ({ ...alert, unitName: OPS_UNITS[alert.unit]?.name || alert.unit })),
      blocks,
      actions,
    };
  }

  /**
   * Opens an alert found by a job outside the watch, such as a parcel stuck with a rider. Like the
   * watch's own, a new high or critical alert is also sent to the admins.
   */
  async function report(alert: NewAlert): Promise<OpsAlert> {
    const raised = await store.raiseAlert(alert, iso(now()));
    if (raised.isNew && notify && SEVERITY_RANK[raised.alert.severity] >= SEVERITY_RANK.high) await notify(raised.alert);
    return raised.alert;
  }

  async function closeAlert(id: string, admin: string, note: string) {
    const alert = await store.closeAlert(id, admin, note.slice(0, 500), iso(now()));
    if (alert) await store.logAction(admin, 'Resolved an alert', alert.subject, `${alert.title}${note ? ` — ${note.slice(0, 200)}` : ''}`);
    return alert;
  }

  async function blockByAdmin(ip: string, hours: number, reason: string, admin: string) {
    const t = now();
    const minutes = Math.min(Math.max(Math.round(hours * 60), 15), MAX_BLOCK_MIN);
    const until = t + minutes * 60 * 1000;
    await store.block(ip, iso(until), reason.slice(0, 200) || 'Shut out by an admin', admin, iso(t));
    blockCache?.until.set(ip, until);
    await store.logAction(admin, 'Shut out an address', ip, `${Math.round(minutes / 60 * 10) / 10} hour(s): ${reason.slice(0, 200)}`);
  }

  async function unblockByAdmin(ip: string, admin: string) {
    const removed = await store.unblock(ip, iso(now()));
    blockCache?.until.delete(ip);
    if (removed) await store.logAction(admin, 'Let an address back in', ip, '');
    return removed;
  }

  async function checkNow(admin: string) {
    await sweep(true);
    await store.logAction(admin, 'Ran a check now', null, '');
  }

  return { observe, sweep, middleware, overview, report, closeAlert, blockByAdmin, unblockByAdmin, checkNow, blockedUntil };
}

export type Ops = ReturnType<typeof createOps>;

/** A valid IPv4 or IPv6 address, for the admin's manual block form. */
export function isIpAddress(value: string): boolean {
  if (/^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(value)) return true;
  return value.includes(':') && /^[0-9a-f:.]{2,45}$/i.test(value);
}

/** Keeps every record in memory. Used by the tests, and when Supabase is not set up. */
export function memoryOpsStore(): OpsStore & { signals: Array<{ kind: SignalKind; ip: string; at: string }> } {
  const signals: Array<{ kind: SignalKind; ip: string; at: string }> = [];
  const alerts: OpsAlert[] = [];
  const blocks = new Map<string, OpsBlock>();
  const actions: OpsAction[] = [];
  const state = new Map<string, string>();
  let next = 1;
  return {
    signals,
    async addSignal(kind, ip) {
      signals.push({ kind, ip, at: new Date().toISOString() });
    },
    async countSignals(kind, ip, sinceIso) {
      return signals.filter((s) => s.kind === kind && s.ip === ip && s.at >= sinceIso).length;
    },
    async signalKindsSince(sinceIso) {
      return signals.filter((s) => s.at >= sinceIso).map((s) => s.kind);
    },
    async raiseAlert(input, nowIso) {
      const open = alerts.find((a) => a.rule === input.rule && a.subject === input.subject && a.status === 'open');
      if (open) {
        open.hits += 1;
        open.last_at = nowIso;
        open.detail = input.detail;
        if (SEVERITY_RANK[input.severity] > SEVERITY_RANK[open.severity]) open.severity = input.severity;
        return { alert: open, isNew: false };
      }
      const alert: OpsAlert = {
        id: `ops-${next++}`,
        ...input,
        status: 'open',
        hits: 1,
        first_at: nowIso,
        last_at: nowIso,
        closed_at: null,
        closed_by: null,
        note: null,
      };
      alerts.push(alert);
      return { alert, isNew: true };
    },
    async listAlerts() {
      return [...alerts];
    },
    async closeAlert(id, by, note, nowIso) {
      const alert = alerts.find((a) => a.id === id && a.status === 'open');
      if (!alert) return null;
      Object.assign(alert, { status: 'closed', closed_by: by, note: note || null, closed_at: nowIso });
      return alert;
    },
    async activeBlocks(nowIso) {
      return [...blocks.values()].filter((b) => b.until > nowIso);
    },
    async block(ip, untilIso, reason, by, nowIso) {
      blocks.set(ip, { ip, until: untilIso, reason, created_by: by, created_at: nowIso });
    },
    async unblock(ip) {
      return blocks.delete(ip);
    },
    async logAction(admin, action, target, detail) {
      actions.unshift({ admin, action, target, detail, created_at: new Date().toISOString() });
    },
    async listActions(limit) {
      return actions.slice(0, limit);
    },
    async getState(key) {
      return state.get(key) ?? null;
    },
    async setState(key, value) {
      state.set(key, value);
    },
    async stuckPayments() {
      return 0;
    },
    async failedPayments() {
      return 0;
    },
    async forget(beforeIso) {
      for (let i = signals.length - 1; i >= 0; i -= 1) if (signals[i].at < beforeIso) signals.splice(i, 1);
    },
  };
}
