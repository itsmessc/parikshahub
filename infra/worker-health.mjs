import { readFile } from 'node:fs/promises';
try {
  const heartbeat = Number(await readFile('/tmp/worker-heartbeat', 'utf8'));
  process.exit(Date.now() - heartbeat < Number(process.env.WORKER_HEARTBEAT_MAX_AGE_MS??15000) ? 0 : 1);
} catch { process.exit(1); }
