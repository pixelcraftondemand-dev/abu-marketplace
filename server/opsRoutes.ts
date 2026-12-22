import type { Express, Request, Response } from 'express';
import { afterReply } from './background.js';
import { sendOpsAlert } from './mailer.js';
import { createOps, isIpAddress, memoryOpsStore, OPS_UNITS, type OpsAlert } from './ops.js';
import { supabaseOpsStore } from './opsStore.js';
import { clientIp, rateLimit, sanitizeLongText, sanitizeText } from './security.js';
import { adminEmails } from './storeSubmissions.js';
import { authRejectionReason, isSupabaseConfigured } from './supabase.js';

const store = isSupabaseConfigured() ? supabaseOpsStore() : memoryOpsStore();

/**
 * Emails the admins about a new urgent alert, at most once every ten minutes so an attack
 * from many addresses cannot flood their inboxes. The operations center lists them all.
 */
async function mailAdmins(alert: OpsAlert): Promise<void> {
  const last = Date.parse((await store.getState('alert_mail_at')) || '') || 0;
  if (Date.now() - last < 10 * 60 * 1000) return;
  await store.setState('alert_mail_at', new Date().toISOString());
  await Promise.all(
    adminEmails().map((to) =>
      sendOpsAlert({
        to,
        unitName: OPS_UNITS[alert.unit]?.name || 'the operations watch',
        severity: alert.severity,
        title: alert.title,
        detail: alert.detail,
        advice: alert.advice,
      }),
    ),
  );
}

export const ops = createOps({
  store,
  allowIps: (process.env.OPS_ALLOW_IPS || '').split(','),
  notify: mailAdmins,
});

/** Goes before every other middleware, so it also sees the requests they refuse. */
export function installOpsWatch(app: Express): void {
  app.use(ops.middleware((work, label) => afterReply(work, label), authRejectionReason));
}

/**
 * Runs `work` after a reply once `everyMs` has passed since any server last ran it. The host's own
 * schedule runs once a day; between those runs, visits to the shop keep things moving.
 */
export function installTrafficJob(app: Express, key: string, everyMs: number, work: () => Promise<unknown>): void {
  let lastAt = 0;
  let running: Promise<void> | null = null;
  const runIfDue = async () => {
    lastAt = Date.now();
    const stored = Date.parse((await store.getState(key)) || '') || 0;
    if (Date.now() - stored < everyMs) {
      lastAt = stored; // another server ran it; look again when its turn is over
      return;
    }
    await store.setState(key, new Date(lastAt).toISOString());
    await work();
  };
  app.use((_req, res, next) => {
    if (!running && Date.now() - lastAt >= everyMs) {
      // Hooked on `end`, not on the finish event: Vercel must know about the work before the
      // reply has gone, or it stops the function there.
      const end = res.end.bind(res) as (...args: unknown[]) => Response;
      res.end = ((...args: unknown[]) => {
        if (!running) {
          running = runIfDue().finally(() => {
            running = null;
          });
          afterReply(running, key);
        }
        return end(...args);
      }) as typeof res.end;
    }
    next();
  });
}

/** Returns the admin's name, or answers 401/403 and returns null. */
type AdminCheck = (req: Request, res: Response) => Promise<string | null>;

/** The operations center's admin-only routes. Mount after the JSON body parser. */
export function installOpsRoutes(app: Express, requireAdmin: AdminCheck): void {
  const admin = async (req: Request, res: Response) => {
    if (!rateLimit(req, res, 'admin-ops', 120, 60 * 1000)) return null;
    const who = await requireAdmin(req, res);
    if (who) res.setHeader('Cache-Control', 'no-store');
    return who;
  };

  app.get('/api/admin/ops', async (req: Request, res: Response) => {
    if (!(await admin(req, res))) return;
    try {
      res.json({ success: true, data: await ops.overview() });
    } catch (err) {
      console.error('[ops] overview failed:', err instanceof Error ? err.message : err);
      res.status(503).json({ success: false, error: 'This could not load. Please try again.' });
    }
  });

  app.post('/api/admin/ops/alerts/:id/close', async (req: Request, res: Response) => {
    const who = await admin(req, res);
    if (!who) return;
    const alert = await ops.closeAlert(String(req.params.id).slice(0, 80), who, sanitizeLongText(req.body?.note, 500));
    if (!alert) return res.status(404).json({ success: false, error: 'That alert is already resolved' });
    res.json({ success: true, data: alert });
  });

  app.post('/api/admin/ops/blocks', async (req: Request, res: Response) => {
    const who = await admin(req, res);
    if (!who) return;
    const ip = sanitizeText(req.body?.ip, 45);
    const hours = Number(req.body?.hours);
    if (!isIpAddress(ip)) return res.status(400).json({ success: false, error: 'Enter a valid address' });
    if (ip === clientIp(req)) {
      return res.status(400).json({ success: false, error: 'That is the address you are using now' });
    }
    if (!Number.isFinite(hours) || hours <= 0) return res.status(400).json({ success: false, error: 'Choose how long' });
    await ops.blockByAdmin(ip, hours, sanitizeText(req.body?.reason, 200), who);
    res.json({ success: true });
  });

  app.delete('/api/admin/ops/blocks/:ip', async (req: Request, res: Response) => {
    const who = await admin(req, res);
    if (!who) return;
    const removed = await ops.unblockByAdmin(String(req.params.ip).slice(0, 45), who);
    res.json({ success: true, data: { removed } });
  });

  app.post('/api/admin/ops/check', async (req: Request, res: Response) => {
    const who = await admin(req, res);
    if (!who) return;
    await ops.checkNow(who);
    res.json({ success: true, data: await ops.overview() });
  });
}
