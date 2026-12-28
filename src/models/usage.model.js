import { DAILY_LIMITS } from '../constants.js';
import { pool } from '../db/postgres.js';

/** Today's counts for one student. The day follows India time. */
export async function getUsageToday(userId) {
  const { rows } = await pool.query(
    `SELECT resumes, interviews, ai_calls FROM usage_daily
     WHERE user_id = $1 AND day = (now() AT TIME ZONE 'Asia/Kolkata')::date`,
    [userId],
  );
  return rows[0] ?? { resumes: 0, interviews: 0, ai_calls: 0 };
}

/**
 * Takes one of today's `resumes` or `interviews`. Returns false if none are left.
 * Checking and counting in one statement means two requests cannot both take the last one.
 */
export async function takeDailySlot(db, userId, counter) {
  const { rowCount } = await db.query(
    `INSERT INTO usage_daily AS u (user_id, ${counter}) VALUES ($1, 1)
     ON CONFLICT (user_id, day) DO UPDATE SET ${counter} = u.${counter} + 1 WHERE u.${counter} < $2`,
    [userId, DAILY_LIMITS[counter]],
  );
  return rowCount === 1;
}

/** Gives a slot back on the day it was taken, which may not be today. */
export const refundDailySlot = (db, userId, counter, takenAt) =>
  db.query(
    `UPDATE usage_daily SET ${counter} = greatest(0, ${counter} - 1)
     WHERE user_id = $1 AND day = ($2::timestamptz AT TIME ZONE 'Asia/Kolkata')::date`,
    [userId, takenAt],
  );

export const countAiCall = (userId) =>
  pool.query(
    `INSERT INTO usage_daily AS u (user_id, ai_calls) VALUES ($1, 1)
     ON CONFLICT (user_id, day) DO UPDATE SET ai_calls = u.ai_calls + 1`,
    [userId],
  );
