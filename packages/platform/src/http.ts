import { randomUUID } from 'node:crypto';
import express, { type Express, type ErrorRequestHandler, type Response } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import type { ServiceName } from '@parikshahub/contracts';

export function createApi(service: ServiceName, pool: pg.Pool, options:{jsonLimit?:string}={}): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.locals.traceId = randomUUID();
    res.setHeader('X-Trace-Id', res.locals.traceId as string);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });
  app.use(express.json({ limit: options.jsonLimit??'32kb', verify: (_req, res, buffer) => { (res as Response).locals.rawBody = Buffer.from(buffer); } }));
  app.get('/health/live', (_req, res) => { res.json({ service, status: 'live' }); });
  app.get('/health/ready', async (_req, res) => {
    try { await pool.query('SELECT 1'); res.json({ service, status: 'ready' }); }
    catch { res.status(503).json({ service, status: 'unavailable' }); }
  });
  return app;
}
export function startApi(app: Express, pool: pg.Pool, service: ServiceName): void {
  app.use((_req, res) => { res.status(404).json({ code: 'not_found', traceId: res.locals.traceId }); });
  const handler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    const invalid = error instanceof z.ZodError || (error instanceof SyntaxError && 'body' in error);
    console.error(JSON.stringify({ service, code: invalid ? 'invalid_request' : 'request_failed', traceId: res.locals.traceId }));
    const tooLarge=error&&typeof error==='object'&&'status'in error&&error.status===413;
    res.status(tooLarge?413:invalid ? 422 : 500).json({ code: tooLarge?'request_too_large':invalid ? 'invalid_request' : 'internal_error', traceId: res.locals.traceId });
  };
  app.use(handler);
  const server = app.listen(Number(process.env.PORT ?? 3000), '0.0.0.0', () => console.log(JSON.stringify({ service, code: 'api_started' })));
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => {
    server.close(() => { void pool.end().then(() => process.exit(0)); });
    setTimeout(() => process.exit(1), 10000).unref();
  });
}
