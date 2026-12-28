import { pool } from '../db/postgres.js';

// clock_timestamp(), not now(): time spent waiting for a lock must not come off the student's clock.
const TURN = `t.*,
  t.deadline_at + $2 * interval '1 second' < now() AS overdue,
  greatest(0, extract(epoch FROM t.deadline_at - clock_timestamp()) * 1000)::int AS left_ms`;

const first = async (db, sql, params) => (await db.query(sql, params)).rows[0];

export const insertTurn = (db, session, mainNo, followupNo, question) =>
  db.query(
    `INSERT INTO turns (session_id, user_id, main_no, followup_no, question_id, topic, question_text, hint_text)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      session.id, session.user_id, mainNo, followupNo,
      question.id, question.topic, question.text, question.hint,
    ],
  );

/** The one turn that is on screen, whether its clock is running or the AI is working. */
export const findLiveTurn = (db, session) =>
  first(db, `SELECT ${TURN} FROM turns t WHERE session_id = $1 AND status IN ('active', 'evaluating')`, [
    session.id,
    session.config.lateSeconds,
  ]);

export const findTurn = (db, session, id) =>
  first(db, `SELECT ${TURN} FROM turns t WHERE session_id = $1 AND id = $3`, [
    session.id,
    session.config.lateSeconds,
    id,
  ]);

/** Shows the next waiting turn and starts its clock. Returns undefined if there is none. */
export const activateNextTurn = (db, session) =>
  first(
    db,
    `UPDATE turns SET status = 'active', deadline_at = clock_timestamp() + $2 * interval '1 second'
     WHERE id = (SELECT id FROM turns WHERE session_id = $1 AND status = 'pending'
                 ORDER BY main_no, followup_no LIMIT 1)
     RETURNING *`,
    [session.id, session.config.turnSeconds],
  );

export const hasPendingTurn = async (db, sessionId) =>
  (await db.query(`SELECT 1 FROM turns WHERE session_id = $1 AND status = 'pending' LIMIT 1`, [sessionId]))
    .rowCount > 0;

/** Stops the clock when a message arrives, and notes whether it was late. */
export const stopClock = (db, id, { graceSeconds, latePenaltyPct }) =>
  db.query(
    `UPDATE turns SET status = 'evaluating',
       remaining_ms = greatest(0, extract(epoch FROM deadline_at - now()) * 1000)::int,
       late_penalty_pct = CASE WHEN now() > deadline_at + $2 * interval '1 second' THEN $3::int ELSE 0 END
     WHERE id = $1`,
    [id, graceSeconds, latePenaltyPct],
  );

/** Restarts the clock with the saved time, or with at least `minMs`. */
export const restartClock = (db, id, minMs = 0) =>
  db.query(
    `UPDATE turns SET status = 'active', late_penalty_pct = 0,
       deadline_at = clock_timestamp() + greatest(remaining_ms, $2) * interval '1 millisecond'
     WHERE id = $1`,
    [id, minMs],
  );

/** Sets a turn's columns. The names always come from our code, never from a request. */
export function updateTurn(db, id, fields) {
  const names = Object.keys(fields);
  return first(
    db,
    `UPDATE turns SET ${names.map((name, i) => `${name} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`,
    [id, ...Object.values(fields)],
  );
}

export const listTurns = async (sessionId, db = pool) =>
  (await db.query('SELECT * FROM turns WHERE session_id = $1 ORDER BY main_no, followup_no', [sessionId])).rows;

/** What this student was asked lately, so the AI does not write the same questions again. */
export const listRecentQuestions = async (userId) =>
  (
    await pool.query(
      'SELECT question_text FROM turns WHERE user_id = $1 AND followup_no = 0 ORDER BY created_at DESC LIMIT 30',
      [userId],
    )
  ).rows.map((row) => row.question_text);

export const insertMessage = (db, turn, { sender, kind, text, clientMessageId }) =>
  first(
    db,
    `INSERT INTO turn_messages (turn_id, user_id, sender, kind, text, client_message_id)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [turn.id, turn.user_id, sender, kind, text, clientMessageId],
  );

export const labelMessage = (db, id, kind) =>
  db.query('UPDATE turn_messages SET kind = $2 WHERE id = $1', [id, kind]);

export const findByClientId = (db, turnId, clientMessageId) =>
  first(db, 'SELECT id FROM turn_messages WHERE turn_id = $1 AND client_message_id = $2', [turnId, clientMessageId]);

export const listMessages = async (turnIds, db = pool) =>
  (await db.query('SELECT * FROM turn_messages WHERE turn_id = ANY($1) ORDER BY created_at, id', [turnIds])).rows;
