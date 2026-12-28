import { pool } from '../db/postgres.js';

/** Today's counts for one student. The day follows India time. */
export async function getUsageToday(userId) {
  const { rows } = await pool.query(
    `SELECT resumes, interviews FROM usage_daily
     WHERE user_id = $1 AND day = (now() AT TIME ZONE 'Asia/Kolkata')::date`,
    [userId],
  );
  return rows[0] ?? { resumes: 0, interviews: 0 };
}
