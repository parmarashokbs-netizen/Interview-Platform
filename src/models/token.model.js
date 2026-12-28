import {
  AUTH_TOKEN_SECONDS,
  LOGIN_MAX_SECONDS,
  REFRESH_GRACE_SECONDS,
  REFRESH_TOKEN_SECONDS,
} from '../constants.js';
import { pool } from '../db/postgres.js';

/** A login's tokens share a family, which ends LOGIN_MAX_SECONDS after its first token. */
export async function insertRefreshToken(db, userId, familyId, tokenHash) {
  const { rows } = await db.query(
    `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)
     SELECT $1, $2, $3, least(
       now() + $4 * interval '1 second',
       (SELECT min(created_at) FROM refresh_tokens WHERE family_id = $2) + $5 * interval '1 second')
     RETURNING expires_at`,
    [userId, familyId, tokenHash, REFRESH_TOKEN_SECONDS, LOGIN_MAX_SECONDS],
  );
  return rows[0].expires_at;
}

export async function findRefreshToken(tokenHash, db = pool) {
  const { rows } = await db.query(
    `SELECT id, user_id, family_id,
       revoked_at IS NULL AND expires_at > now() AS usable,
       rotated_at IS NOT NULL AS rotated,
       rotated_at > now() - $2 * interval '1 second' AS in_grace
     FROM refresh_tokens WHERE token_hash = $1`,
    [tokenHash, REFRESH_GRACE_SECONDS],
  );
  return rows[0];
}

export const markRotated = (db, id) =>
  db.query('UPDATE refresh_tokens SET rotated_at = now() WHERE id = $1', [id]);

export const revokeFamily = (db, familyId) =>
  db.query('UPDATE refresh_tokens SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL', [familyId]);

export const revokeAllLogins = (db, userId) =>
  db.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);

export const insertAuthToken = (userId, purpose, tokenHash) =>
  pool.query(
    `INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + $4 * interval '1 second')`,
    [userId, purpose, tokenHash, AUTH_TOKEN_SECONDS[purpose]],
  );

export async function findAuthTokenUserId(tokenHash, purpose) {
  const { rows } = await pool.query('SELECT user_id FROM auth_tokens WHERE token_hash = $1 AND purpose = $2', [
    tokenHash,
    purpose,
  ]);
  return rows[0]?.user_id;
}

/** Uses up a one-time token. Returns false if it was already used or has expired. */
export async function useAuthToken(db, tokenHash, purpose) {
  const { rowCount } = await db.query(
    `UPDATE auth_tokens SET used_at = now()
     WHERE token_hash = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now()`,
    [tokenHash, purpose],
  );
  return rowCount === 1;
}

export const useAllAuthTokens = (db, userId, purpose) =>
  db.query('UPDATE auth_tokens SET used_at = now() WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL', [
    userId,
    purpose,
  ]);

/**
 * Deletes tokens that can no longer be used. A login's tokens go together, once the newest has expired:
 * until then an old one must be recognised, because using it again means it was stolen.
 */
export async function deleteExpiredTokens() {
  const logins = await pool.query(
    `DELETE FROM refresh_tokens WHERE family_id IN
       (SELECT family_id FROM refresh_tokens GROUP BY family_id HAVING max(expires_at) < now())`,
  );
  const links = await pool.query('DELETE FROM auth_tokens WHERE expires_at < now()');
  return logins.rowCount + links.rowCount;
}
