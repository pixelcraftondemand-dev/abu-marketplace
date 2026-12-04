import type { Request, Response } from 'express';
import app, { orderSchemaReady } from '../server.js';

export default async function handler(req: Request, res: Response) {
  // Rejects only in production when required order columns are missing.
  await orderSchemaReady;
  return app(req, res);
}
