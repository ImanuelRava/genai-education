import type { Express, Request, Response } from 'express';
import { createApp } from '../server/app.js';

let cachedApp: Express | null = null;

export default function handler(req: Request, res: Response) {
  try {
    if (!cachedApp) {
      cachedApp = createApp();
    }
    return cachedApp(req, res);
  } catch (err) {
    console.error('[Vercel Handler Init Error]', err);
    const message = err instanceof Error ? err.message : 'Server initialization failed';
    res.status(500).json({ success: false, error: message });
  }
}
