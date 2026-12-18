import { createApi, database, loadConfig, startApi } from '@parikshahub/platform';
const config = await loadConfig();
const { pool } = database(config.databaseUrl);
const app = createApi('delivery', pool);
startApi(app, pool, 'delivery');
