import { readFile } from 'node:fs/promises';
import pg from 'pg';

pg.types.setTypeParser(20, Number); // BIGINT ids and counts as plain numbers

export function createPool(connectionString) {
  const pool = new pg.Pool({ connectionString, max: 10 });
  // A dropped idle connection should not take the whole server down.
  pool.on('error', (err) => console.error('Idle database connection lost:', err.message));
  return pool;
}

export async function migrate(pool) {
  await pool.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
}

export async function transaction(pool, work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
