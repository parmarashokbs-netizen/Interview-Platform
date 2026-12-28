import { readdir, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { pool } from './postgres.js';

const dir = new URL('../../migrations/', import.meta.url);

/** Runs each new migrations/*.sql file once, in name order, each in its own transaction. */
export async function migrate() {
  const client = await pool.connect();
  const applied = [];
  try {
    const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      await client.query('BEGIN');
      // Two deploys at once take turns. Transaction-level, so it also works through a pooler.
      await client.query('SELECT pg_advisory_xact_lock(727001)');
      await client.query(
        'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
      );
      const { rowCount } = await client.query(
        'INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING',
        [file],
      );
      if (rowCount) {
        await client.query(await readFile(new URL(file, dir), 'utf8'));
        applied.push(file);
      }
      await client.query('COMMIT');
    }
    return applied;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const applied = await migrate();
    console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date');
  } finally {
    await pool.end();
  }
}
