import { randomUUID } from 'node:crypto';
import { ANALYTICS_CACHE_SECONDS } from '../constants.js';
import { redis } from '../db/redis.js';
import { scoreByTopic, scoresOverTime } from '../models/analytics.model.js';

const versionKey = (userId) => `analytics:version:${userId}`;

/** Redis is only a cache here: without it the answer comes from Postgres. */
const orNull = (promise) => promise.catch(() => null);

async function calculate(userId) {
  const [topics, interviews] = await Promise.all([scoreByTopic(userId), scoresOverTime(userId)]);
  return {
    topics: topics.map((t) => ({ topic: t.topic, averageScore: Number(t.average), questions: t.questions })),
    interviews: interviews.map((i) => ({
      id: i.id,
      role: i.role,
      difficulty: i.difficulty,
      overallScore: Number(i.overall_score),
      endedAt: i.ended_at,
    })),
  };
}

export async function getAnalytics(userId) {
  // The version is read before the scores, so scores that are out of date by the time they are
  // saved land under an old version and are never served.
  const version = await orNull(redis.get(versionKey(userId)));
  const key = `analytics:${userId}:${version ?? 'first'}`;
  const saved = await orNull(redis.get(key));
  if (saved) return JSON.parse(saved);

  const result = await calculate(userId);
  await orNull(redis.set(key, JSON.stringify(result), { expiration: { type: 'EX', value: ANALYTICS_CACHE_SECONDS } }));
  return result;
}

/**
 * Call when a report is saved. The version outlives everything saved under an older one.
 * shortcut: if Redis is down at this moment the old figures can show for up to an hour.
 */
export const forgetAnalytics = (userId) =>
  orNull(redis.set(versionKey(userId), randomUUID(), { expiration: { type: 'EX', value: 2 * ANALYTICS_CACHE_SECONDS } }));
