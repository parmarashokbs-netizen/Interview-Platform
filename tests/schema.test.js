import './setup.js';
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';

const { pool } = await import('../src/db/postgres.js');
const { migrate } = await import('../src/db/migrate.js');

const firstRun = await migrate();
after(() => pool.end());

const q = async (sql, params) => (await pool.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
const UNIQUE = { code: '23505' };
const FOREIGN_KEY = { code: '23503' };
const CHECK = { code: '23514' };

let a, b, session, turn; // two students; A has an interview with one active turn

const addUser = (email) =>
  one(`INSERT INTO users (email, password_hash) VALUES ($1, 'x') RETURNING *`, [email]);
const addSession = (userId, status = 'in_progress', resumeId = null) =>
  one(
    `INSERT INTO interview_sessions (user_id, status, resume_id, role, difficulty, config)
     VALUES ($1, $2, $3, 'backend', 'easy', '{}') RETURNING *`,
    [userId, status, resumeId],
  );
const addTurn = (sessionId, userId, mainNo, status = 'pending') =>
  one(
    `INSERT INTO turns (session_id, user_id, main_no, status, deadline_at, remaining_ms, topic, question_text, hint_text)
     VALUES ($1, $2, $3, $4, now(), 0, 't', 'q', 'h') RETURNING *`,
    [sessionId, userId, mainNo, status],
  );
const addMessage = (kind, clientId, userId = a.id) =>
  one(
    `INSERT INTO turn_messages (turn_id, user_id, sender, kind, text, client_message_id)
     VALUES ($1, $2, 'student', $3, 'indexes speed up reads', $4) RETURNING *`,
    [turn.id, userId, kind, clientId],
  );
const addQuestion = (role, text) =>
  one(
    `INSERT INTO questions (role, difficulty, topic, text, hint, source)
     VALUES ($1, 'easy', 'sql', $2, 'h', 'admin') RETURNING *`,
    [role, text],
  );
const addResume = (userId) => one('INSERT INTO resumes (user_id) VALUES ($1) RETURNING *', [userId]);

beforeEach(async () => {
  await q('TRUNCATE users, questions CASCADE');
  a = await addUser('a@example.com');
  b = await addUser('b@example.com');
  session = await addSession(a.id);
  turn = await addTurn(session.id, a.id, 1, 'active');
});

test('migrations run once', async () => {
  assert.deepEqual(firstRun, ['001_initial_schema.sql', '002_interview_timeouts.sql', '003_list_indexes.sql', '004_row_level_security.sql']);
  assert.deepEqual(await migrate(), []);
  const { n } = await one(
    `SELECT count(*)::int n FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name <> 'schema_migrations'`,
  );
  assert.equal(n, 13);
});

test('Supabase’s own web API can read no table', async () => {
  const open = await q(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity`);
  assert.deepEqual(open, []);
  await q('CREATE ROLE visitor');
  try {
    await q('GRANT USAGE ON SCHEMA public TO visitor');
    await q('GRANT ALL ON ALL TABLES IN SCHEMA public TO visitor');
    const client = await pool.connect();
    try {
      await client.query('SET ROLE visitor');
      assert.equal((await client.query('SELECT * FROM users')).rowCount, 0);
      await assert.rejects(client.query(`INSERT INTO users (email, password_hash) VALUES ('x@example.com', 'x')`), { code: '42501' });
    } finally {
      await client.query('RESET ROLE');
      client.release();
    }
  } finally {
    await q('DROP OWNED BY visitor');
    await q('DROP ROLE visitor');
  }
});

test('email ignores case and new users are candidates', async () => {
  assert.equal(a.role, 'candidate');
  await assert.rejects(addUser('A@Example.com'), UNIQUE);
});

test("one student's rows cannot hang off another's", async () => {
  const resume = await addResume(a.id);
  await assert.rejects(addSession(b.id, 'preparing', resume.id), FOREIGN_KEY);
  await assert.rejects(addTurn(session.id, b.id, 2), FOREIGN_KEY);
  await assert.rejects(addMessage('unlabelled', crypto.randomUUID(), b.id), FOREIGN_KEY);
  await assert.rejects(
    q(`INSERT INTO score_disputes (turn_id, user_id, reason) VALUES ($1, $2, 'r')`, [turn.id, b.id]),
    FOREIGN_KEY,
  );
  await assert.rejects(
    q(
      `INSERT INTO resume_analyses (resume_id, user_id, scored_role, ats_score, score_breakdown, prompt_version, model)
       VALUES ($1, $2, 'backend', 50, '{}', 'v1', 'm')`,
      [resume.id, b.id],
    ),
    FOREIGN_KEY,
  );
});

test('one unfinished interview per student', async () => {
  for (const status of ['preparing', 'in_progress', 'abandoned']) {
    await assert.rejects(addSession(a.id, status), UNIQUE);
  }
  await q(`UPDATE interview_sessions SET status = 'completed', ended_at = now() WHERE id = $1`, [session.id]);
  await addSession(a.id, 'preparing');
});

test('an ended interview must have an end time', async () => {
  await assert.rejects(addSession(b.id, 'completed'), CHECK);
});

test('one live turn per interview', async () => {
  await assert.rejects(addTurn(session.id, a.id, 2, 'active'), UNIQUE);
  await assert.rejects(addTurn(session.id, a.id, 2, 'evaluating'), UNIQUE);
  await addTurn(session.id, a.id, 2, 'pending');
});

test('final score is calculated from the raw score and penalties', async () => {
  const score = async (raw, hint, late) =>
    (
      await one(
        `UPDATE turns SET status = 'evaluated', raw_score = $2, hint_penalty = $3, late_penalty_pct = $4
         WHERE id = $1 RETURNING final_score::float AS s`,
        [turn.id, raw, hint, late],
      )
    ).s;
  assert.equal(turn.final_score, null);
  assert.equal(await score(8, 1, 0), 7);
  assert.equal(await score(8, 1, 20), 5.6);
  assert.equal(await score(0, 1, 20), 0);
  await assert.rejects(score(11, 0, 0), CHECK);
  await assert.rejects(score(null, 0, 0), CHECK);
});

test('a turn whose scoring failed has no score', async () => {
  const set = (raw) =>
    one(`UPDATE turns SET status = 'evaluation_failed', raw_score = $2 WHERE id = $1 RETURNING final_score`, [
      turn.id,
      raw,
    ]);
  assert.equal((await set(null)).final_score, null);
  await assert.rejects(set(5), CHECK);
});

test('a retried message is saved once and a turn has one answer', async () => {
  const clientId = crypto.randomUUID();
  const clarify = await addMessage('clarify', clientId);
  assert.equal(clarify.tsv, null);
  await assert.rejects(addMessage('clarify', clientId), UNIQUE);
  assert.match((await addMessage('answer', crypto.randomUUID())).tsv, /index/);
  await assert.rejects(addMessage('answer', crypto.randomUUID()), UNIQUE);
});

test('a question is unique per role and hints are short', async () => {
  const { id } = await addQuestion('backend', 'What is an index?');
  await assert.rejects(addQuestion('backend', 'what is an INDEX?'), UNIQUE);
  await addQuestion('data', 'What is an index?');
  await assert.rejects(q(`UPDATE questions SET hint = repeat('h', 121) WHERE id = $1`, [id]), CHECK);
});

test('deleting a resume keeps the interview', async () => {
  const resume = await addResume(b.id);
  const { id } = await addSession(b.id, 'in_progress', resume.id);
  await q('DELETE FROM resumes WHERE id = $1', [resume.id]);
  const left = await one('SELECT user_id, resume_id FROM interview_sessions WHERE id = $1', [id]);
  assert.deepEqual(left, { user_id: b.id, resume_id: null });
});

test('deleting a user deletes every row they own', async () => {
  const question = await addQuestion('backend', 'Q');
  const resume = await addResume(a.id);
  await addMessage('answer', crypto.randomUUID());
  await q(`INSERT INTO score_disputes (turn_id, user_id, reason) VALUES ($1, $2, 'r')`, [turn.id, a.id]);
  await q('INSERT INTO usage_daily (user_id) VALUES ($1)', [a.id]);
  await q('INSERT INTO user_question_history (user_id, question_id) VALUES ($1, $2)', [a.id, question.id]);
  await q(
    `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at) VALUES ($1, $1, 'h', now())`,
    [a.id],
  );
  await q(
    `INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at) VALUES ($1, 'verify_email', 'h', now())`,
    [a.id],
  );
  await q(
    `INSERT INTO ai_calls (user_id, task, model, prompt_version, duration_ms) VALUES ($1, 'message', 'm', 'v1', 1)`,
    [a.id],
  );
  await q(
    `INSERT INTO resume_analyses (resume_id, user_id, scored_role, ats_score, score_breakdown, prompt_version, model)
     VALUES ($1, $2, 'backend', 50, '{}', 'v1', 'm')`,
    [resume.id, a.id],
  );

  const tables = await q(
    `SELECT table_name AS t FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'user_id'`,
  );
  assert.equal(tables.length, 11);
  const count = async (t) => (await one(`SELECT count(*)::int n FROM ${t} WHERE user_id = $1`, [a.id])).n;
  for (const { t } of tables) assert.ok((await count(t)) > 0, `${t} has a row to delete`);
  await q('DELETE FROM users WHERE id = $1', [a.id]);
  for (const { t } of tables) assert.equal(await count(t), 0, t);
  assert.equal((await q('SELECT 1 FROM questions')).length, 1);
});
