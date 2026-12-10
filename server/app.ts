import dotenv from 'dotenv';
dotenv.config();
import express, { type Express, type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { registerLlmRoutes } from './llm.js';
import { registerChemistryRoutes } from './chemistry.js';
import { registerVizRoutes } from './viz.js';
import { registerDatabaseRoutes } from './databases.js';
import { registerNetworkRoutes } from './network.js';
import { registerChatRoutes } from './chat.js';
import { registerExtractionRoutes } from './extraction.js';

function resolveRootDir(): string {
  const cwd = process.cwd();
  const candidates = [
    cwd,
    path.join(cwd, 'public'),
    path.join(cwd, 'dist'),
  ];
  try {
    if (typeof import.meta !== 'undefined' && import.meta.url) {
      const parent = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
      candidates.push(parent, path.join(parent, 'public'), path.join(parent, 'dist'));
    }
  } catch {
    // Ignore in CommonJS environments
  }
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return cwd;
}

export function createApp(): Express {
  const app = express();
  const ROOT_DIR = resolveRootDir();

  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      success: true,
      status: 'healthy',
      version: '2.2.0',
      runtime: 'nodejs',
      platform: process.env.VERCEL ? 'vercel' : process.env.FLY_APP_NAME ? 'fly.io' : 'node',
      components: {
        rdkit: false,
        gemini: Boolean(process.env.GEMINI_API_KEY),
        async_support: true,
      },
    });
  });

  app.get('/api/status', (_req: Request, res: Response) => {
    res.json({
      success: true,
      service: 'GenAI Research Platform',
      version: '2.2.0',
      features: {
        async_support: true,
        http_llm_client: true,
        rag_integration: true,
        database_integration: true,
      },
      endpoints: {
        network: '/api/network',
        molecules: '/api/molecules',
        reactions: '/api/reactions',
        gnn: '/api/gnn/*',
        pca: '/api/pca/*',
        llm: '/api/llm/*',
        knowledge_graph: '/api/knowledge-graph',
        nicobot_chat: '/api/nicobot/chat',
        redcross_chat: '/api/redcross/chat',
        database: '/api/database/*',
        redcross_database: '/api/redcross-database/*',
        extract: '/api/extract/*',
      },
    });
  });

  registerLlmRoutes(app);
  registerChemistryRoutes(app);
  registerVizRoutes(app);
  registerDatabaseRoutes(app);
  registerNetworkRoutes(app);
  registerChatRoutes(app);
  registerExtractionRoutes(app);

  const STATIC_SUBDIRS = [
    'AI',
    'TMC',
    'virus',
    'reductive-coupling',
    'technical-modules',
    'logic_flow',
    'css',
  ];

  for (const dir of STATIC_SUBDIRS) {
    const dirPath = path.join(ROOT_DIR, dir);
    if (fs.existsSync(dirPath)) {
      app.use(`/${dir}`, express.static(dirPath, { index: 'index.html' }));
    }
  }

  const sendHome = (_req: Request, res: Response) => {
    const indexPath = path.join(ROOT_DIR, 'index.html');
    if (!fs.existsSync(indexPath)) {
      res.status(404).send('index.html not found');
      return;
    }
    res.sendFile(indexPath);
  };

  app.get('/', sendHome);

  app.get('/index.html', sendHome);

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ success: false, error: 'API endpoint not found' });
  });

  app.use((err: Error & { status?: number; code?: string }, req: Request, res: Response, _next: NextFunction) => {
    console.error('[Server Error]', err);
    if (req.path.startsWith('/api/')) {
      const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : err.status || 500;
      res.status(status).json({ success: false, error: err.message || 'Internal server error' });
      return;
    }
    res.status(500).send('Internal server error');
  });

  return app;
}
