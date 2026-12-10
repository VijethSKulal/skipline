import { createApp } from './app.js';
import { createPool, migrate } from './db.js';

const production = process.env.NODE_ENV === 'production';
const { DATABASE_URL, PORT = 4180 } = process.env;
if (!DATABASE_URL) throw new Error('DATABASE_URL is not set. For local use, run "npm run dev".');
if (production && !process.env.JWT_SECRET) throw new Error('JWT_SECRET must be set in production.');

const pool = createPool(DATABASE_URL);
await migrate(pool);
const { server } = createApp({ pool, production, jwtSecret: process.env.JWT_SECRET ?? 'local-development-only' });
server.listen(Number(PORT), () => console.log(`SkipLine server ready on port ${PORT}`));
