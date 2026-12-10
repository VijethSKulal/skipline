import { startLocalDatabase } from './local-db.js';

const { url } = await startLocalDatabase({ folder: '.pgdata', port: 5544, persistent: true });
process.env.DATABASE_URL = url;
await import('./index.js');
