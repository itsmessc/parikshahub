import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { database, loadConfig } from '@parikshahub/platform';
const config = await loadConfig();
const { pool, db } = database(config.databaseUrl);
try { await migrate(db, { migrationsFolder: 'services/exam-operations/migrations' }); }
finally { await pool.end(); }
