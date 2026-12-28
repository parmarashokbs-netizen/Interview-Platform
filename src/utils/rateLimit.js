import { RateLimiterMemory, RateLimiterRedis, RateLimiterRes } from 'rate-limiter-flexible';
import { RATE_LIMITS } from '../constants.js';
import { redis } from '../db/redis.js';
import { AppError } from './AppError.js';
import { sha256 } from './crypto.js';

const limiters = Object.fromEntries(
  Object.entries(RATE_LIMITS).map(([name, limits]) => [
    name,
    limits.map(([points, duration]) => {
      const options = { keyPrefix: `limit:${name}:${duration}`, points, duration };
      return new RateLimiterRedis({
        ...options,
        storeClient: redis,
        useRedisPackage: true,
        rejectIfRedisNotReady: true,
        // Counts in this process while Redis is down.
        insuranceLimiter: new RateLimiterMemory(options),
      });
    }),
  ]),
);

// Keys can be email addresses, so only their hash goes to Redis.
const hashKey = (key) => sha256(key).toString('base64url');

/** Counts one request against every key, or throws RATE_LIMITED. */
export async function consumeLimit(name, ...keys) {
  try {
    await Promise.all(keys.flatMap((key) => limiters[name].map((l) => l.consume(hashKey(key)))));
  } catch (err) {
    if (!(err instanceof RateLimiterRes)) throw err;
    throw new AppError('RATE_LIMITED', 'Too many requests. Please wait and try again.', {
      retryAfter: Math.ceil(err.msBeforeNext / 1000),
    });
  }
}

/** Gives back one request, for limits that count failures only. */
export async function refundLimit(name, ...keys) {
  await Promise.all(keys.flatMap((key) => limiters[name].map((l) => l.reward(hashKey(key)))));
}
