import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { database } from '@parikshahub/platform';
import { settings } from './config.js';
const { pool, db } = database((await settings()).databaseUrl);
try { await migrate(db, { migrationsFolder: 'simulators/payment-gateway/migrations' }); }
finally { await pool.end(); }
