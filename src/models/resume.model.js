import { pool } from '../db/postgres.js';
import { cursorTime } from '../utils/pagination.js';

const FINAL = `('done', 'rejected', 'unreadable', 'failed')`;

const LATEST_ANALYSIS = `LEFT JOIN LATERAL (
  SELECT * FROM resume_analyses WHERE resume_id = r.id AND user_id = r.user_id ORDER BY created_at DESC LIMIT 1
) a ON true`;

const first = async (db, sql, params) => (await db.query(sql, params)).rows[0];

export const insertResume = (db, { id, userId, targetRole, storageKey }) =>
  first(
    db,
    `INSERT INTO resumes (id, user_id, target_role, storage_key) VALUES ($1, $2, $3, $4) RETURNING id, status`,
    [id, userId, targetRole, storageKey],
  );

export async function listResumes(userId, limit, [time, id] = []) {
  const { rows } = await pool.query(
    `SELECT r.id, r.status, r.target_role, r.created_at, a.scored_role, a.ats_score, ${cursorTime('r.created_at')}
     FROM resumes r ${LATEST_ANALYSIS}
     WHERE r.user_id = $1 AND ($3::timestamptz IS NULL OR (r.created_at, r.id) < ($3, $4::uuid))
     ORDER BY r.created_at DESC, r.id DESC LIMIT $2`,
    [userId, limit, time, id],
  );
  return rows;
}

export const findResume = (userId, id) =>
  first(
    pool,
    `SELECT r.id, r.status, r.target_role, r.storage_key, r.pdf_delete_at, r.created_at,
       a.scored_role, a.ats_score, a.score_breakdown, a.gaps, a.skills, a.issues, a.suggested_roles
     FROM resumes r ${LATEST_ANALYSIS} WHERE r.id = $1 AND r.user_id = $2`,
    [id, userId],
  );

export const lockResume = (db, userId, id) =>
  first(db, 'SELECT id FROM resumes WHERE id = $1 AND user_id = $2 FOR UPDATE', [id, userId]);

export const deleteResume = (db, userId, id) =>
  db.query('DELETE FROM resumes WHERE id = $1 AND user_id = $2', [id, userId]);

/*
 * The queries below are for the worker, which has no logged-in student. They change nothing once
 * a resume has a final status, so a job that runs twice cannot undo or repeat its result.
 */

export const findUnfinished = (id) =>
  first(pool, `SELECT * FROM resumes WHERE id = $1 AND status NOT IN ${FINAL}`, [id]);

/** Returns the resume, or undefined if it was deleted or already finished. */
export async function updateUnfinished(db, id, fields) {
  const names = Object.keys(fields); // always written in our code, never from a request
  return first(
    db,
    `UPDATE resumes SET ${names.map((name, i) => `${name} = $${i + 2}`).join(', ')}
     WHERE id = $1 AND status NOT IN ${FINAL} RETURNING *`,
    [id, ...Object.values(fields)],
  );
}

export const insertAnalysis = (db, resume, a) =>
  db.query(
    `INSERT INTO resume_analyses (resume_id, user_id, scored_role, ats_score, score_breakdown,
       gaps, skills, issues, suggested_roles, prompt_version, model)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      resume.id,
      resume.user_id,
      a.scoredRole,
      a.score,
      // pg would send a JS array as a Postgres array, not as JSON.
      ...[a.breakdown, a.gaps, a.skills, a.issues, a.suggestedRoles].map((value) => JSON.stringify(value)),
      a.promptVersion,
      a.model,
    ],
  );

/** IDs of resumes whose PDF has passed its deletion date. */
export const listOldFiles = async () =>
  (await pool.query('SELECT id FROM resumes WHERE storage_key IS NOT NULL AND pdf_delete_at < now()')).rows.map(
    (row) => row.id,
  );

/** A student's resumes that still have a file. Locked, so the worker cannot move a file meanwhile. */
export const lockResumesWithFiles = async (db, userId) =>
  (
    await db.query('SELECT id FROM resumes WHERE user_id = $1 AND storage_key IS NOT NULL FOR UPDATE', [userId])
  ).rows.map((row) => row.id);

export const lockResumeFile = (db, id) =>
  first(db, 'SELECT id FROM resumes WHERE id = $1 AND storage_key IS NOT NULL FOR UPDATE', [id]);

/** Notes that the file is gone. A resume still unfinished after so long can never be finished. */
export const forgetFile = (db, id) =>
  db.query(
    `UPDATE resumes SET storage_key = NULL, status = CASE WHEN status IN ${FINAL} THEN status ELSE 'failed' END
     WHERE id = $1`,
    [id],
  );
