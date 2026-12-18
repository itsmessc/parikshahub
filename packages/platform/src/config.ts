import { readFile } from 'node:fs/promises';
import { z } from 'zod';
const configSchema = z.object({ databaseUrl: z.string().min(1), brokerUrl: z.string().min(1), publicKeyFile: z.string().min(1) });
export async function loadConfig() {
  const parsed: unknown = JSON.parse(await readFile(process.env.CONFIG_FILE ?? '/run/config/runtime.json', 'utf8'));
  return configSchema.parse(parsed);
}
