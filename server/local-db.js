import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';

const root = fileURLToPath(new URL('..', import.meta.url));

async function answers(url) {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 2000 });
  try {
    await client.connect();
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

/** A real PostgreSQL kept inside this folder. It listens on its own port and needs no setup. */
export async function startLocalDatabase({ folder, port, persistent }) {
  const databaseDir = join(root, folder);
  const url = `postgres://skipline:skipline@localhost:${port}/skipline`;
  if (await answers(url)) return { url, stop: async () => {} }; // still running from last time

  const db = new EmbeddedPostgres({
    databaseDir,
    port,
    persistent,
    user: 'skipline',
    password: 'skipline',
    // UTF-8 so names in Kannada, Hindi and so on can be stored on Windows too.
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => {},
    onError: (message) => process.env.DEBUG_DB && console.error(String(message)),
  });
  if (!existsSync(join(databaseDir, 'PG_VERSION'))) await db.initialise();
  await db.start();
  if (!(await answers(url))) await db.createDatabase('skipline');
  return { url, stop: () => db.stop() };
}
