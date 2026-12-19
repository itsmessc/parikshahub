import { z } from 'zod';
import { authentication, createApi, database, loadConfig, requireAdmin, startApi } from '@parikshahub/platform';
import { resultRoutes } from "./results.js";
const config = await loadConfig();
const { pool } = database(config.databaseUrl);
const app = createApi('results', pool);
const authenticate = await authentication(config.publicKeyFile);
app.get('/api/v1/admin/foundation/probes/:probeId', authenticate, requireAdmin, async (req, res) => {
  const probeId = z.uuid().parse(req.params.probeId);
  const result = await pool.query('SELECT probe_id AS "probeId", event_id AS "eventId", effect_count AS "effectCount" FROM foundation_receipts WHERE probe_id = $1', [probeId]);
  if (!result.rowCount) { res.status(404).json({ code: 'probe_pending' }); return; }
  res.json(result.rows[0]);
});
resultRoutes(app,pool,authenticate);
startApi(app, pool, 'results');
