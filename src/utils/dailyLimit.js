import { AppError } from './AppError.js';

const DAY_MS = 86_400_000;
const INDIA_OFFSET_MS = 5.5 * 3_600_000;

/** Retry-After points to midnight in India, when the counts start again. */
export const quotaExceeded = (message) =>
  new AppError('QUOTA_EXCEEDED', message, {
    retryAfter: Math.ceil((DAY_MS - ((Date.now() + INDIA_OFFSET_MS) % DAY_MS)) / 1000),
  });
