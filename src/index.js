import { app } from './app.js';
import { pool } from './db/postgres.js';
import { boss, startQueue } from './db/queue.js';
import { redis } from './db/redis.js';
import { env } from './utils/env.js';
import { log } from './utils/log.js';
import { startWorker } from './worker.js';

// Not awaited: the app also works without Redis, and the client keeps trying to connect.
redis.connect().catch(() => {});
await startQueue();

if (env.PROCESS_TYPE !== 'api') await startWorker();

let server;
if (env.PROCESS_TYPE !== 'worker') {
  server = app.listen(env.PORT, (err) => {
    if (err) throw err;
    log('info', 'started', { port: env.PORT, process: env.PROCESS_TYPE, ai: env.GEMINI_API_KEY ? env.GEMINI_MODEL : 'fake' });
  });
}

// The host sends SIGTERM on every deploy: finish open requests and jobs, then exit.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, async () => {
    log('info', 'stopping', { signal });
    if (server) await new Promise((resolve) => server.close(resolve));
    await boss.stop({ timeout: 15_000 });
    redis.destroy();
    await pool.end();
  });
}
