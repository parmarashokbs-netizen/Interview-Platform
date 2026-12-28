import { KEEP_DAYS } from '../constants.js';
import { pool } from '../db/postgres.js';

export const insertAiCall = (c) =>
  pool.query(
    `INSERT INTO ai_calls (user_id, task, model, prompt_version, input_tokens, output_tokens, duration_ms, error, raw_output)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [c.userId, c.task, c.model, c.promptVersion, c.inputTokens, c.outputTokens, c.durationMs, c.error, c.rawOutput],
  );

/** The reply can contain personal data. The rest of the row stays, for statistics. */
export const clearOldRawOutput = async () =>
  (
    await pool.query(
      `UPDATE ai_calls SET raw_output = NULL
       WHERE raw_output IS NOT NULL AND created_at < now() - $1 * interval '1 day'`,
      [KEEP_DAYS.rawAiOutput],
    )
  ).rowCount;
