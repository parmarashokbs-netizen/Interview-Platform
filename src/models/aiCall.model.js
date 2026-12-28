import { pool } from '../db/postgres.js';

export const insertAiCall = (c) =>
  pool.query(
    `INSERT INTO ai_calls (user_id, task, model, prompt_version, input_tokens, output_tokens, duration_ms, error, raw_output)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [c.userId, c.task, c.model, c.promptVersion, c.inputTokens, c.outputTokens, c.durationMs, c.error, c.rawOutput],
  );
