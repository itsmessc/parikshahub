import { createHash } from 'node:crypto';
import { database, loadConfig, passwordHash } from '@parikshahub/platform';
import { roles } from '@parikshahub/contracts';
const { pool } = database((await loadConfig()).databaseUrl);
try {
  const hash = await passwordHash('DemoOnly!2026');
  for (const role of roles) {
    const hex = createHash('sha256').update(`demo:${role}`).digest('hex');
    const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
    await pool.query('INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, $3, $4) ON CONFLICT (email) DO NOTHING', [id, `${role}@demo.local`, hash, role]);
  }
  console.log(JSON.stringify({ code: 'synthetic_users_seeded', roles: roles.length }));
} finally { await pool.end(); }
