import type { Express, Request, Response } from 'express';
import { createApp } from '../server/app.js';

let cachedApp: Express | null = null;

function restoreApiUrl(rawUrl: string | undefined): string {
  const url = new URL(rawUrl || '/api/health', 'http://localhost');
  const rewrittenPath = url.searchParams.get('__path');
  if (rewrittenPath !== null) {
    url.searchParams.delete('__path');
    const cleanSub = rewrittenPath.startsWith('/') ? rewrittenPath : `/${rewrittenPath}`;
    const qs = url.searchParams.toString();
    return `/api${cleanSub === '/' ? '' : cleanSub}${qs ? `?${qs}` : ''}`;
  }
  return `${url.pathname}${url.search}`;
}

export default function handler(req: Request, res: Response) {
  try {
    req.url = restoreApiUrl(req.url);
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
