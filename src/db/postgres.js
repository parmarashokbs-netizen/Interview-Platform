import pg from 'pg';
import { env } from '../utils/env.js';
import { log } from '../utils/log.js';

export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  max: env.DB_POOL_MAX,
  connectionTimeoutMillis: 5000,
});

// Without this listener, a dropped idle connection would crash the process.
pool.on('error', (err) => log('error', 'postgres_idle_client', { error: err.message }));

/** Runs `work(client)` in one transaction. Throwing rolls everything back. */
export async function transaction(work) {
  const client = await pool.connect();
  let broken;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    // If even ROLLBACK fails, the connection is discarded instead of reused.
    await client.query('ROLLBACK').catch((e) => (broken = e));
    throw err;
  } finally {
    client.release(broken);
  }
}
