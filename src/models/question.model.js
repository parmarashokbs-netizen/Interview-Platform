import { pool } from '../db/postgres.js';

/**
 * Bank questions for one interview. New ones come first in random order, then the ones this
 * student saw longest ago.
 */
export async function pickQuestions(userId, role, difficulty, limit) {
  const { rows } = await pool.query(
    `SELECT q.id, q.topic, q.text, q.hint, h.question_id IS NOT NULL AS seen
     FROM questions q
     LEFT JOIN user_question_history h ON h.question_id = q.id AND h.user_id = $1
     WHERE q.role = $2 AND q.difficulty = $3 AND q.active
     ORDER BY h.last_seen_at NULLS FIRST, random() LIMIT $4`,
    [userId, role, difficulty, limit],
  );
  return rows;
}

export const recordSeen = (db, userId, questionId) =>
  db.query(
    `INSERT INTO user_question_history AS h (user_id, question_id) VALUES ($1, $2)
     ON CONFLICT (user_id, question_id) DO UPDATE SET times_seen = h.times_seen + 1, last_seen_at = now()`,
    [userId, questionId],
  );

export const recordScore = (db, userId, questionId, score) =>
  db.query(
    `UPDATE user_question_history SET best_score = greatest(best_score, $3)
     WHERE user_id = $1 AND question_id = $2`,
    [userId, questionId, score],
  );

/** Returns undefined if this role already has this question. */
export const insertQuestion = async ({ role, difficulty, topic, text, hint }) =>
  (
    await pool.query(
      `INSERT INTO questions (role, difficulty, topic, text, hint, source) VALUES ($1, $2, $3, $4, $5, 'admin')
       ON CONFLICT (role, md5(lower(text))) DO NOTHING RETURNING id, role, difficulty, topic, text, hint`,
      [role, difficulty, topic, text, hint],
    )
  ).rows[0];
