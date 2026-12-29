import { DELETION_WAIT_DAYS, KEEP_DAYS } from '../constants.js';
import { pool } from '../db/postgres.js';
import { cursorTime } from '../utils/pagination.js';

const COLUMNS = `id, email, password_hash, role, target_role, email_verified_at,
  deletion_requested_at + ${DELETION_WAIT_DAYS} * interval '1 day' AS deletion_date`;

const first = async (db, sql, params) => (await db.query(sql, params)).rows[0];

/** Returns the new user's ID, or undefined if the email is taken. */
export async function insertUser(db, email, passwordHash) {
  const row = await first(
    db,
    'INSERT INTO users (email, password_hash) VALUES ($1, $2) ON CONFLICT (lower(email)) DO NOTHING RETURNING id',
    [email, passwordHash],
  );
  return row?.id;
}

export const findUserByEmail = (email, db = pool) =>
  first(db, `SELECT ${COLUMNS} FROM users WHERE lower(email) = lower($1)`, [email]);

export const findUserById = (id, db = pool) => first(db, `SELECT ${COLUMNS} FROM users WHERE id = $1`, [id]);

/**
 * Every change to a student's logins locks their row first. Otherwise "cancel every login"
 * could miss a token that is being created at the same moment.
 * NO KEY, so it does not block inserts that only refer to the user: the worker makes those while
 * holding an interview lock, and a plain FOR UPDATE here could then deadlock with it.
 */
export const lockUser = (db, id) => first(db, `SELECT ${COLUMNS} FROM users WHERE id = $1 FOR NO KEY UPDATE`, [id]);

export const markEmailVerified = (db, id) =>
  db.query('UPDATE users SET email_verified_at = coalesce(email_verified_at, now()) WHERE id = $1', [id]);

export const setPassword = (db, id, passwordHash) =>
  db.query('UPDATE users SET password_hash = $2 WHERE id = $1', [id, passwordHash]);

export const setTargetRole = (id, targetRole) =>
  pool.query('UPDATE users SET target_role = $2 WHERE id = $1', [id, targetRole]);

/** Asking twice keeps the first date. */
export const requestDeletion = (db, id) =>
  first(
    db,
    `UPDATE users SET deletion_requested_at = coalesce(deletion_requested_at, now()) WHERE id = $1 RETURNING ${COLUMNS}`,
    [id],
  );

export const cancelDeletion = (id) =>
  pool.query('UPDATE users SET deletion_requested_at = NULL WHERE id = $1', [id]);

const DUE = `(deletion_requested_at < now() - ${DELETION_WAIT_DAYS} * interval '1 day'
  OR (email_verified_at IS NULL AND created_at < now() - ${KEEP_DAYS.unverifiedAccounts} * interval '1 day'))`;

/** IDs of accounts whose waiting period is over, and of those that never verified their email. */
export const listUsersToDelete = async () =>
  (await pool.query(`SELECT id FROM users WHERE ${DUE}`)).rows.map((row) => row.id);

/** Returns undefined if the student has cancelled the deletion, or verified, in the meantime. */
export const lockUserToDelete = (db, id) =>
  first(db, `SELECT id FROM users WHERE id = $1 AND ${DUE} FOR UPDATE`, [id]);

/** Every other table follows, through ON DELETE CASCADE. */
export const deleteUser = (db, id) => db.query('DELETE FROM users WHERE id = $1', [id]);

export const isAdmin = async (id) =>
  (await pool.query("SELECT 1 FROM users WHERE id = $1 AND role = 'admin'", [id])).rowCount === 1;

/** For admins. */
export const listUsers = async (limit, [time, id] = []) =>
  (
    await pool.query(
      `SELECT id, email, role, created_at, ${cursorTime('created_at')} FROM users
       WHERE $2::timestamptz IS NULL OR (created_at, id) < ($2, $3::uuid)
       ORDER BY created_at DESC, id DESC LIMIT $1`,
      [limit, time, id],
    )
  ).rows;
