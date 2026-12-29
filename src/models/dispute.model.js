import { pool } from '../db/postgres.js';
import { cursorTime } from '../utils/pagination.js';

/** Returns undefined if this turn was already disputed: the first reason is kept. */
export const insertDispute = async (turnId, userId, reason) =>
  (
    await pool.query(
      `INSERT INTO score_disputes (turn_id, user_id, reason) VALUES ($1, $2, $3)
       ON CONFLICT (turn_id) DO NOTHING RETURNING *`,
      [turnId, userId, reason],
    )
  ).rows[0];

export const findDisputes = async (turnIds) =>
  (await pool.query('SELECT * FROM score_disputes WHERE turn_id = ANY($1)', [turnIds])).rows;

/** For admins: what is needed to judge a score, and nothing about who the student is. */
export async function listDisputes(status, limit, [time, id] = []) {
  const { rows } = await pool.query(
    `SELECT d.id, d.reason, d.status, d.created_at, ${cursorTime('d.created_at')},
       s.role, s.difficulty, t.topic, t.question_text, t.status AS turn_status, t.raw_score, t.hint_penalty,
       t.late_penalty_pct, t.final_score, t.feedback,
       (SELECT m.text FROM turn_messages m WHERE m.turn_id = t.id AND m.kind = 'answer') AS answer
     FROM score_disputes d JOIN turns t ON t.id = d.turn_id JOIN interview_sessions s ON s.id = t.session_id
     WHERE d.status = $1 AND ($3::timestamptz IS NULL OR (d.created_at, d.id) < ($3, $4::uuid))
     ORDER BY d.created_at DESC, d.id DESC LIMIT $2`,
    [status, limit, time, id],
  );
  return rows;
}

/** Returns undefined if there is no such dispute, or it was already decided the other way. */
export const setDisputeStatus = async (id, status) =>
  (
    await pool.query(
      `UPDATE score_disputes SET status = $2 WHERE id = $1 AND status IN ('open', $2) RETURNING id, status`,
      [id, status],
    )
  ).rows[0];

export const disputeExists = async (id) =>
  (await pool.query('SELECT 1 FROM score_disputes WHERE id = $1', [id])).rowCount === 1;
