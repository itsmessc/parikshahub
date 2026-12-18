import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
export function database(url: string) {
  const pool = new pg.Pool({ connectionString: url, max: 10, connectionTimeoutMillis: 3000, statement_timeout: 10000 });
  pool.on('error', () => console.error(JSON.stringify({ level: 'error', code: 'database_idle_connection_failed' })));
  return { pool, db: drizzle(pool) };
}
export async function transaction<T>(pool: pg.Pool, run: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}
