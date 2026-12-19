import { readFile } from 'node:fs/promises';
import { database } from '@parikshahub/platform';
// This one-shot setup process alone mounts the bootstrap administrator credential.
const adminPassword = (await readFile('/run/bootstrap/postgres-password', 'utf8')).trim();
const gatewayPassword = (await readFile('/run/config/db-password', 'utf8')).trim();
if (!/^[a-f0-9]{48}$/.test(gatewayPassword)) throw new Error('Invalid generated gateway database password');
const { pool } = database(`postgresql://bootstrap_admin:${adminPassword}@postgres:5432/postgres`);
try {
  if (!(await pool.query("SELECT 1 FROM pg_roles WHERE rolname='payment_gateway'")).rowCount) await pool.query(`CREATE ROLE payment_gateway LOGIN PASSWORD '${gatewayPassword}'`);
  if (!(await pool.query("SELECT 1 FROM pg_database WHERE datname='payment_gateway'")).rowCount) await pool.query('CREATE DATABASE payment_gateway OWNER payment_gateway');
  await pool.query('REVOKE CONNECT ON DATABASE payment_gateway FROM PUBLIC');
  await pool.query('GRANT CONNECT ON DATABASE payment_gateway TO payment_gateway');
} finally { await pool.end(); }
