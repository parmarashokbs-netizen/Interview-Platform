import { api, boss, pool, student } from './helpers.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { prepareJob, reportJob } from '../src/jobs/interview.job.js';
import { failTurnJob, turnJob } from '../src/jobs/turn.job.js';

export const HANDLERS = {
  'interview.prepare': prepareJob,
  'turn.message': turnJob,
  'turn.failed': failTurnJob,
  'interview.report': reportJob,
};
export const LONG = 'A long and careful answer that explains the idea with one example.';

export const one = async (sql, params) => (await pool.query(sql, params)).rows[0];

/** Runs every waiting interview job, including those that other jobs add. */
export async function runJobs() {
  for (let found = true; found; ) {
    found = false;
    for (const [name, handler] of Object.entries(HANDLERS)) {
      for (let job; ([job] = await boss.fetch(name)), job; found = true) {
        await handler(job.data);
        await boss.complete(name, job.id);
      }
    }
  }
}

export const startInterview = (s, body = {}) =>
  api('POST', '/interviews', { access: s.access, body: { difficulty: 'easy', role: 'Backend developer', ...body } });
export const active = (s) => api('GET', '/interviews/active', { access: s.access });
export const act = (s, id, action) => api('POST', `/interviews/${id}/${action}`, { access: s.access });
export const report = (s, id) => api('GET', `/interviews/${id}`, { access: s.access });
export const send = (s, id, turnId, text = LONG, clientMessageId = randomUUID()) =>
  api('POST', `/interviews/${id}/turns/${turnId}/messages`, { access: s.access, body: { text, clientMessageId } });

/** A student whose first question is on screen. */
export async function interviewing(body) {
  const s = await student();
  const started = await startInterview(s, body);
  assert.equal(started.status, 202);
  await runJobs();
  return { s, id: started.body.id, turn: (await active(s)).body.turn };
}

/** Sends a message to the current turn, runs the AI, and returns what the student sees next. */
export async function say(s, id, text) {
  const { turn } = (await active(s)).body;
  const res = await send(s, id, turn.id, text);
  assert.equal(res.status, 202);
  await runJobs();
  return (await active(s)).body;
}

/** Makes the current clock run out `seconds` ago. Takes the interview lock, as the app always does. */
export const lateBy = (id, seconds) =>
  pool.query(
    `WITH s AS (SELECT id FROM interview_sessions WHERE id = $1 FOR UPDATE)
     UPDATE turns SET deadline_at = now() - $2 * interval '1 second' FROM s WHERE session_id = s.id AND status = 'active'`,
    [id, seconds],
  );

/** Pretends the student has been away for `minutes`. */
export const away = async (id, minutes) => {
  await pool.query(`UPDATE interview_sessions SET last_activity_at = last_activity_at - $2 * interval '1 minute' WHERE id = $1`, [id, minutes]);
  await pool.query(`UPDATE turns SET deadline_at = deadline_at - $2 * interval '1 minute' WHERE session_id = $1 AND status = 'active'`, [id, minutes]);
};

export const interviewsUsed = async (s) =>
  (await one('SELECT coalesce(sum(interviews), 0)::int n FROM usage_daily WHERE user_id = $1', [s.id])).n;
export const sessionRow = (id) => one('SELECT * FROM interview_sessions WHERE id = $1', [id]);
export const turnRow = (id) => one('SELECT * FROM turns WHERE id = $1', [id]);
