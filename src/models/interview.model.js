import { KEEP_DAYS } from '../constants.js';
import { pool } from '../db/postgres.js';
import { cursorTime } from '../utils/pagination.js';

const UNFINISHED = `('preparing', 'in_progress', 'abandoned')`;

// The time rules, checked by the database clock: idle for 30 minutes, gone for 24 hours,
// or still preparing after 10 minutes.
const SESSION = `s.*,
  s.last_activity_at < now() - interval '30 minutes' AS idle,
  s.last_activity_at < now() - interval '24 hours' AS lapsed,
  s.created_at < now() - interval '10 minutes' AS stuck`;

const first = async (db, sql, params) => (await db.query(sql, params)).rows[0];

/*
 * Every change to an interview locks its session row first, so that the API, the worker and the
 * clean-up job take turns.
 */
export const lockSession = (db, userId, id) =>
  first(db, `SELECT ${SESSION} FROM interview_sessions s WHERE id = $1 AND user_id = $2 FOR UPDATE`, [id, userId]);

export const lockUnfinished = (db, userId) =>
  first(
    db,
    `SELECT ${SESSION} FROM interview_sessions s WHERE user_id = $1 AND status IN ${UNFINISHED} FOR UPDATE`,
    [userId],
  );

/** For the worker, which has no logged-in student. */
export const lockSessionForJob = (db, id) =>
  first(db, `SELECT ${SESSION} FROM interview_sessions s WHERE id = $1 FOR UPDATE`, [id]);

export const findSessionForJob = (id) => first(pool, 'SELECT * FROM interview_sessions WHERE id = $1', [id]);

export const insertSession = (db, { userId, role, difficulty, resumeId, config }) =>
  first(
    db,
    `INSERT INTO interview_sessions (user_id, role, difficulty, resume_id, config)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [userId, role, difficulty, resumeId, config],
  );

export const setStatus = (db, id, status) =>
  first(
    db,
    `UPDATE interview_sessions s SET status = $2,
       ended_at = CASE WHEN $2 IN ('completed', 'failed', 'expired', 'discarded') THEN now() END
     WHERE id = $1 RETURNING ${SESSION}`,
    [id, status],
  );

/** The student did something: both time limits and the timeout count start again. */
export const touch = (db, id) =>
  db.query('UPDATE interview_sessions SET last_activity_at = now(), timeouts_in_row = 0 WHERE id = $1', [id]);

export const countTimeout = async (db, id) =>
  (
    await first(
      db,
      'UPDATE interview_sessions SET timeouts_in_row = timeouts_in_row + 1 WHERE id = $1 RETURNING timeouts_in_row',
      [id],
    )
  ).timeouts_in_row;

export const discardUnfinished = (db, userId) =>
  db.query(
    `UPDATE interview_sessions SET status = 'discarded', ended_at = now()
     WHERE user_id = $1 AND status IN ${UNFINISHED}`,
    [userId],
  );

export async function listSessions(userId, limit, [time, id] = []) {
  const { rows } = await pool.query(
    `SELECT *, ${cursorTime('created_at')} FROM interview_sessions
     WHERE user_id = $1 AND ($3::timestamptz IS NULL OR (created_at, id) < ($3, $4::uuid))
     ORDER BY created_at DESC, id DESC LIMIT $2`,
    [userId, limit, time, id],
  );
  return rows;
}

export const findSession = (userId, id) =>
  first(pool, 'SELECT * FROM interview_sessions WHERE id = $1 AND user_id = $2', [id, userId]);

/** Averages each main question with its follow-ups first, then the main questions. */
export const calculateScore = async (id) =>
  (
    await first(
      pool,
      `SELECT avg(score) AS overall FROM (
         SELECT avg(final_score) AS score FROM turns
         WHERE session_id = $1 AND final_score IS NOT NULL GROUP BY main_no
       ) per_question`,
      [id],
    )
  ).overall;

/** Saves the report once. Returns undefined if another run already did. */
export const saveReport = (db, id, overallScore, report) =>
  first(
    db,
    `UPDATE interview_sessions SET overall_score = $2, report = $3
     WHERE id = $1 AND status = 'completed' AND report IS NULL RETURNING *`,
    [id, overallScore, report],
  );

/** IDs of interviews that a time limit has passed for, whether or not the student comes back. */
export const listOverdueSessions = async () =>
  (
    await pool.query(
      `SELECT id FROM (SELECT ${SESSION} FROM interview_sessions s WHERE status IN ${UNFINISHED}) s
       WHERE (status = 'preparing' AND stuck) OR (status = 'in_progress' AND idle) OR (status = 'abandoned' AND lapsed)`,
    )
  ).rows.map((row) => row.id);

/** Deletes interviews that ended without a report, with their questions and messages. */
export const deleteOldUnfinished = async () =>
  (
    await pool.query(
      `DELETE FROM interview_sessions WHERE status IN ('expired', 'discarded', 'failed')
       AND ended_at < now() - $1 * interval '1 day'`,
      [KEEP_DAYS.unfinishedInterviews],
    )
  ).rowCount;
