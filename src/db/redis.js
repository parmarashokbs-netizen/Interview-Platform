import { createClient } from 'redis';
import { env } from '../utils/env.js';
import { log } from '../utils/log.js';

/** Rate limits and cache only: the app must keep working without it. */
export const redis = createClient({
  url: env.REDIS_URL,
  // Fail at once while disconnected, so callers can use their fallback.
  disableOfflineQueue: true,
  // Together these drop a connection that has gone silent, instead of hanging on it.
  pingInterval: 3000,
  socket: {
    connectTimeout: 5000,
    socketTimeout: 7000,
    reconnectStrategy: (retries) => Math.min(500 * 2 ** retries, 15_000),
  },
});

redis.on('error', (err) => log('error', 'redis', { error: err.message || err.code }));
redis.on('ready', () => log('info', 'redis_ready'));
