import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { fileURLToPath } from 'url';
import { join, dirname } from 'path';
import { SqliteStorage } from './storage/sqlite.js';
import { JsonStorage } from './storage/json.js';
import { Storage } from './types.js';
import { FlagEvaluator } from './evaluator.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { requireAdminSession, SessionStore } from './middleware/adminAuth.js';
import { createFlagsRouter } from './routes/flags.js';
import { createEvaluateRouter } from './routes/evaluate.js';
import { createAdminRouter } from './routes/admin.js';
import { createAuthRouter } from './routes/auth.js';
import { createProjectsRouter } from './routes/projects.js';
import { createAdminFlagsRouter } from './routes/adminFlags.js';
import { createAdminEvaluateRouter } from './routes/adminEvaluate.js';
import { createMcpRouter } from './mcp/server.js';
import { nanoid } from 'nanoid';
import { FlagChangeBus } from './events/flagChangeBus.js';
import { EventEmittingStorage } from './storage/eventEmittingStorage.js';
import { createAdminEventsRouter } from './routes/adminEvents.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface ServerConfig {
  port: number;
  /** Address to bind to. Defaults to 127.0.0.1: exposing FlagForge is an explicit choice. */
  host?: string;
  storageType: 'sqlite' | 'json';
  storagePath: string;
  adminPassword?: string;
  mcpToken?: string;
}

/**
 * Determines whether the MCP endpoint should be mounted: only if the token is present and non-empty
 * (after trim). Pure function, extracted to be testable without starting a real listener.
 */
export function shouldMountMcp(token?: string): boolean {
  return typeof token === 'string' && token.trim() !== '';
}

export const DEFAULT_HOST = '127.0.0.1';

/**
 * Resolves the bind address: the given host (trimmed), or 127.0.0.1 when missing/blank.
 * "localhost" is mapped to 127.0.0.1 too: Node may resolve it to ::1 only, which would
 * make the server unreachable via 127.0.0.1 (e.g. from a reverse proxy).
 */
export function resolveHost(host?: string): string {
  const trimmed = host?.trim();
  if (!trimmed || trimmed.toLowerCase() === 'localhost') return DEFAULT_HOST;
  return trimmed;
}

/** URL shown to the user for the given bind address. */
export function displayUrl(host: string, port: number): string {
  const shown = host === DEFAULT_HOST ? 'localhost' : host.includes(':') ? `[${host}]` : host;
  return `http://${shown}:${port}`;
}

export interface StartResult {
  adminPassword: string;
  generatedPassword: boolean;
  url: string;
}

export async function startServer(config: ServerConfig): Promise<StartResult> {
  let adminPassword = config.adminPassword;
  let generatedPassword = false;
  if (!adminPassword) {
    adminPassword = `ff_admin_${nanoid(32)}`;
    generatedPassword = true;
    console.log('\n========================================');
    console.log('  ADMIN PASSWORD GENERATED (ADMIN_PASSWORD not set)');
    console.log('  A new one is generated at every start.');
    console.log(`  ${adminPassword}`);
    console.log('  Set ADMIN_PASSWORD in your .env to keep it stable.');
    console.log('========================================\n');
  }
  process.env.ADMIN_PASSWORD = adminPassword;

  const app = express();
  const sessions: SessionStore = new Map();

  setInterval(() => {
    const now = new Date();
    for (const [token, expiresAt] of sessions) {
      if (expiresAt <= now) sessions.delete(token);
    }
  }, 3_600_000).unref();

  app.use(cors());
  app.use(express.json());
  app.use(cookieParser());

  let realStorage: Storage;
  if (config.storageType === 'json') {
    realStorage = new JsonStorage(config.storagePath);
  } else {
    realStorage = new SqliteStorage(config.storagePath);
  }

  await realStorage.initialize();
  console.log(`✓ Storage initialized (${config.storageType})`);

  await realStorage.bootstrapAdminKey();
  console.log('✓ UI admin key ready');

  const flagChangeBus = new FlagChangeBus();
  const storage: Storage = new EventEmittingStorage(realStorage, flagChangeBus);

  const evaluator = new FlagEvaluator();
  const authMiddleware = createAuthMiddleware(storage);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', storage: config.storageType });
  });

  app.use('/auth', createAuthRouter(sessions));
  app.use('/admin', requireAdminSession(sessions), createAdminRouter(storage));
  app.use('/admin', requireAdminSession(sessions), createProjectsRouter(storage));
  app.use('/admin/flags', requireAdminSession(sessions), createAdminFlagsRouter(storage));
  app.use('/admin/evaluate', requireAdminSession(sessions), createAdminEvaluateRouter(storage, evaluator));
  app.use('/admin/events', requireAdminSession(sessions), createAdminEventsRouter(flagChangeBus));
  app.use('/api/flags', authMiddleware, createFlagsRouter(storage));
  app.use('/api/evaluate', authMiddleware, createEvaluateRouter(storage, evaluator));

  const mcpToken = config.mcpToken ?? process.env.MCP_TOKEN;
  if (shouldMountMcp(mcpToken)) {
    app.use('/mcp', createMcpRouter(storage, evaluator, mcpToken as string));
    console.log('✓ MCP endpoint mounted at /mcp');
  }

  const uiDistPath = join(__dirname, '../ui/dist');
  app.use(express.static(uiDistPath));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  app.get('*', (_req, res) => {
    res.sendFile(join(uiDistPath, 'index.html'), (err) => {
      if (err) res.status(404).send('Not found');
    });
  });

  const host = resolveHost(config.host);
  const url = displayUrl(host, config.port);

  await new Promise<void>((resolve, reject) => {
    const server = app.listen(config.port, host, () => resolve());
    server.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') {
        reject(new Error(`Port ${config.port} is already in use. Choose another port or free the current one.`));
      } else if (err.code === 'EADDRNOTAVAIL' || err.code === 'ENOTFOUND') {
        reject(new Error(`Cannot bind to host "${host}": the address is not available on this machine. Check HOST in your .env.`));
      } else {
        reject(err);
      }
    });
  });

  console.log(`\n🚀 FlagForge is running on ${url}`);
  console.log(`   Storage: ${config.storageType}`);
  console.log(`   Path: ${config.storagePath}\n`);

  return { adminPassword, generatedPassword, url };
}
