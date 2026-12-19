import { readFile } from 'node:fs/promises';
import { z } from 'zod';
export const gatewaySettingsSchema = z.object({ url: z.url(), apiToken: z.string().min(32), callbackSecret: z.string().min(32) });
export async function gatewaySettings() { return gatewaySettingsSchema.parse(JSON.parse(await readFile('/run/config/gateway.json', 'utf8'))); }
