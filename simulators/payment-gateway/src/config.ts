import { readFile } from 'node:fs/promises';
import { z } from 'zod';
export async function settings() {
  return z.object({ databaseUrl: z.string(), apiToken: z.string().min(32), controlToken: z.string().min(32), callbackSecret: z.string().min(32) })
    .parse(JSON.parse(await readFile('/run/config/gateway.json', 'utf8')));
}
