import { createApi, database, loadConfig, startApi } from '@parikshahub/platform';
const config = await loadConfig();
const { pool } = database(config.databaseUrl);
const app = createApi('exam-operations', pool);
startApi(app, pool, 'exam-operations');
