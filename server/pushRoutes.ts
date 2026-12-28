/**
 * The ABU app tells the shop where to send phone notifications (server/push.ts).
 *
 *   GET    /api/push/setup    whether this account should be asked to allow notifications
 *   POST   /api/push/devices  this phone now belongs to the signed-in account
 *   DELETE /api/push/devices  forget this phone (after sign-out); the token itself is the proof
 */
import type { Express, Request, Response } from 'express';
import { isPushToken, pushSender, removePushDevices, savePushDevice, type PushPlatform } from './push.js';
import { rateLimit } from './security.js';
import { isSupabaseConfigured } from './supabase.js';

export interface PushRouteDeps {
  /** The signed-in account, or null. */
  currentUser: (req: Request) => Promise<{ id: string } | null>;
  /** Whether this account sells anything, so a new order could come in for it. */
  sells: (userId: string) => Promise<boolean>;
  /** Whether push is set up on the server; defaults to FIREBASE_SERVICE_ACCOUNT being set. */
  pushReady?: () => boolean;
}

const platformOf = (value: unknown): PushPlatform => (value === 'ios' ? 'ios' : 'android');

export function installPushRoutes(app: Express, deps: PushRouteDeps): void {
  const pushReady = deps.pushReady ?? (() => pushSender() !== null);

  app.get('/api/push/setup', async (req: Request, res: Response) => {
    if (!rateLimit(req, res, 'push-setup', 30, 10 * 60 * 1000)) return;
    const user = await deps.currentUser(req);
    if (!user) return res.status(401).json({ success: false, error: 'Please sign in to continue' });
    try {
      // Buyers are not asked yet: today only sellers have something worth a notification.
      const ask = pushReady() && isSupabaseConfigured() && (await deps.sells(user.id));
      res.json({ success: true, ask });
    } catch (err) {
      console.error('[push] could not check the account:', err instanceof Error ? err.message : err);
      res.json({ success: true, ask: false });
    }
  });

  app.post('/api/push/devices', async (req: Request, res: Response) => {
    if (!rateLimit(req, res, 'push-devices', 20, 10 * 60 * 1000)) return;
    const user = await deps.currentUser(req);
    if (!user) return res.status(401).json({ success: false, error: 'Please sign in to continue' });
    const token = req.body?.token;
    if (!isPushToken(token)) return res.status(400).json({ success: false, error: 'That is not a phone notification token' });
    try {
      await savePushDevice(user.id, token, platformOf(req.body?.platform));
      res.json({ success: true });
    } catch (err) {
      console.error('[push] could not save a phone:', err instanceof Error ? err.message : err);
      res.status(503).json({ success: false, error: 'Could not turn on notifications right now. Please try again shortly.' });
    }
  });

  app.delete('/api/push/devices', async (req: Request, res: Response) => {
    if (!rateLimit(req, res, 'push-devices', 20, 10 * 60 * 1000)) return;
    const token = req.body?.token;
    if (!isPushToken(token)) return res.status(400).json({ success: false, error: 'That is not a phone notification token' });
    await removePushDevices([token]);
    res.json({ success: true });
  });
}
