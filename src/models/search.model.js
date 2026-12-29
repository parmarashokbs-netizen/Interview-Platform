import { pool } from '../db/postgres.js';
import { cursorTime } from '../utils/pagination.js';

// websearch_to_tsquery accepts anything a person may type, including quotes and "-word".
// shortcut: whole words only, so "postg" does not find "Postgres"; use pg_trgm if students miss that.

/** Bank questions with this student's own history. Never selects the hint. */
export async function searchQuestions(userId, { q, role, limit, cursor: [time, id] = [] }) {
  const { rows } = await pool.query(
    `SELECT q.id, q.role, q.difficulty, q.topic, q.text, h.times_seen, h.best_score, ${cursorTime('q.created_at')}
     FROM questions q LEFT JOIN user_question_history h ON h.question_id = q.id AND h.user_id = $1
     WHERE q.active AND q.tsv @@ websearch_to_tsquery('english', $2) AND ($3::text IS NULL OR q.role = $3)
       AND ($5::timestamptz IS NULL OR (q.created_at, q.id) < ($5, $6::uuid))
     ORDER BY q.created_at DESC, q.id DESC LIMIT $4`,
    [userId, q, role, limit, time, id],
  );
  return rows;
}

/** Only this student's answers, and only from interviews whose report they can already read. */
export async function searchAnswers(userId, { q, limit, cursor: [time, id] = [] }) {
  const { rows } = await pool.query(
    `SELECT m.id, m.text, m.created_at, ${cursorTime('m.created_at')},
       t.id AS turn_id, t.session_id, t.topic, t.question_text, t.final_score
     FROM turn_messages m JOIN turns t ON t.id = m.turn_id JOIN interview_sessions s ON s.id = t.session_id
     WHERE m.user_id = $1 AND t.user_id = $1 AND s.user_id = $1 AND s.report IS NOT NULL
       AND m.kind = 'answer' AND m.tsv @@ websearch_to_tsquery('english', $2)
       AND ($4::timestamptz IS NULL OR (m.created_at, m.id) < ($4, $5::uuid))
     ORDER BY m.created_at DESC, m.id DESC LIMIT $3`,
    [userId, q, limit, time, id],
  );
  return rows;
}
