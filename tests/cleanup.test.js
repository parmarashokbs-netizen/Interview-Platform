import { api, boss, login, PASSWORD, pool, start, stop, student } from './helpers.js';
import {
  act, active, away, interviewing, interviewsUsed, LONG, one, report, runJobs, say, send, sessionRow, startInterview,
} from './interviewHelpers.js';
import { getResume, processed, runResumes, storage, upload } from './resumeHelpers.js';
import assert from 'node:assert/strict';
import { after, afterEach, before, test } from 'node:test';
import { purgeJob, sweepJob } from '../src/jobs/cleanup.job.js';
import { resumeJob } from '../src/jobs/resume.job.js';
import { turnJob } from '../src/jobs/turn.job.js';
import { deleteForever } from '../src/services/account.service.js';
import { fakeAi } from '../src/utils/fakeAi.js';

before(async () => {
  await start();
  await pool.query(
    `INSERT INTO questions (role, difficulty, topic, text, hint, source)
     SELECT 'Backend developer', 'easy', 'T', 'Bank question ' || n, 'Hint', 'admin' FROM generate_series(1, 20) n`,
  );
});
after(stop);
afterEach(() => (storage.down = false));

const status = async (id) => (await sessionRow(id))?.status;
const older = (table, column, id, days) =>
  pool.query(`UPDATE ${table} SET ${column} = ${column} - $2 * interval '1 day' WHERE id = $1`, [id, days]);
const askDeletion = (s) => api('DELETE', '/me', { access: s.access, body: { password: PASSWORD } });
const exists = async (s) => (await one('SELECT count(*)::int n FROM users WHERE id = $1', [s.id])).n === 1;

/** How many rows each table still has for a student. New tables are included by themselves. */
async function rowsOf(s) {
  const { rows } = await pool.query(
    `SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'user_id'`,
  );
  assert.ok(rows.length >= 10);
  const counts = { users: (await one('SELECT count(*)::int n FROM users WHERE id = $1', [s.id])).n };
  for (const { table_name: t } of rows) counts[t] = (await one(`SELECT count(*)::int n FROM ${t} WHERE user_id = $1`, [s.id])).n;
  return counts;
}

test('the sweep pauses, ends and refunds interviews nobody came back to', async () => {
  const [here, idle, gone, stuck, lost] = [await interviewing(), await interviewing(), await interviewing(), await student(), await interviewing()];
  await away(here.id, 29);
  await away(idle.id, 31);
  await away(gone.id, 24 * 60 + 1);
  const stuckId = (await startInterview(stuck)).body.id;
  await pool.query(`UPDATE interview_sessions SET created_at = now() - interval '11 minutes' WHERE id = $1`, [stuckId]);
  await send(lost.s, lost.id, lost.turn.id); // its reply never comes
  await away(lost.id, 24 * 60 + 1);

  await Promise.all([sweepJob(), sweepJob()]);
  await sweepJob();
  assert.deepEqual(
    [await status(here.id), await status(idle.id), await status(gone.id), await status(stuckId), await status(lost.id)],
    ['in_progress', 'abandoned', 'expired', 'failed', 'expired'],
  );
  assert.equal(await interviewsUsed(stuck), 0);
  assert.equal(await interviewsUsed(gone.s), 1);
  assert.equal((await act(idle.s, idle.id, 'continue')).body.status, 'in_progress'); // still theirs to finish
  await runJobs();
});

test('the sweep and a returning student cannot clash', async () => {
  for (let i = 0; i < 5; i++) {
    const { s, id } = await interviewing();
    await away(id, 31);
    const [back] = await Promise.all([act(s, id, 'continue'), sweepJob()]);
    assert.equal(back.status, 200);
    assert.equal((await active(s)).body.status, 'in_progress');
  }
});

test('unfinished interviews go 1 day after they end; finished ones stay', async () => {
  const [old, recent, done] = [await interviewing(), await interviewing(), await interviewing()];
  await act(old.s, old.id, 'discard');
  await act(recent.s, recent.id, 'discard');
  for (let i = 0; i < 5; i++) await say(done.s, done.id, 'skip');
  await older('interview_sessions', 'ended_at', old.id, 1.01);
  await older('interview_sessions', 'ended_at', recent.id, 0.99);
  await older('interview_sessions', 'ended_at', done.id, 400);
  await purgeJob();
  assert.deepEqual([await status(old.id), await status(recent.id), await status(done.id)], [undefined, 'discarded', 'completed']);
  assert.equal((await one('SELECT count(*)::int n FROM turns WHERE session_id = $1', [old.id])).n, 0);
  assert.equal((await report(done.s, done.id)).body.turns.length, 5);
  assert.equal(await interviewsUsed(old.s), 1); // deleting it does not give the daily interview back
});

test('raw AI output goes after 7 days, but the statistics stay', async () => {
  const { s, id } = await interviewing();
  await say(s, id, LONG);
  await pool.query(`INSERT INTO ai_calls (user_id, task, model, prompt_version, duration_ms, raw_output, created_at)
    VALUES ($1, 'message', 'old', 'v', 5, 'private', now() - interval '7 days 1 minute')`, [s.id]);
  await purgeJob();
  const { rows } = await pool.query('SELECT model, raw_output IS NULL AS cleared, duration_ms IS NOT NULL AS kept FROM ai_calls WHERE user_id = $1 ORDER BY model', [s.id]);
  assert.deepEqual(rows, [{ model: 'fake', cleared: false, kept: true }, { model: 'old', cleared: true, kept: true }]);
});

test('a PDF goes after 30 days; its score stays', async () => {
  const { s, id, resume } = await processed();
  const newer = await processed();
  const key = `resumes/${id}.pdf`;
  assert.ok(resume.downloadUrl && storage.files.has(key));
  await older('resumes', 'pdf_delete_at', id, 30.01);
  await older('resumes', 'pdf_delete_at', newer.id, 29.99);

  storage.down = true;
  await assert.rejects(purgeJob(), /clean-up steps failed/);
  assert.ok((await getResume(s, id)).body.downloadUrl); // not forgotten while the file still exists
  storage.down = false;
  await purgeJob();
  await purgeJob();
  assert.ok(!storage.files.has(key) && storage.files.has(`resumes/${newer.id}.pdf`));
  const { body } = await getResume(s, id);
  assert.deepEqual([body.status, body.score, body.downloadUrl], ['done', resume.score, null]);
});

test('unverified accounts go after 7 days', async () => {
  const add = async (days, verified) =>
    (await one(`INSERT INTO users (email, password_hash, created_at, email_verified_at)
      VALUES (gen_random_uuid() || '@example.com', 'x', now() - $1 * interval '1 day', $2) RETURNING id`, [days, verified])).id;
  const [old, young, verified] = [await add(7.01), await add(6.99), await add(400, new Date())];
  await purgeJob();
  const { rows } = await pool.query('SELECT id FROM users WHERE id = ANY($1)', [[old, young, verified]]);
  assert.deepEqual(rows.map((r) => r.id).sort(), [young, verified].sort());
});

test('a login’s tokens stay together until the newest expires', async () => {
  const s = await student();
  const rotated = await api('POST', '/auth/refresh', { cookie: s.cookie });
  assert.equal(rotated.status, 200);
  const family = (at) => pool.query(`UPDATE refresh_tokens SET expires_at = now() + $2 * interval '1 day' WHERE user_id = $1 AND rotated_at IS ${at} NULL`, [s.id, -1]);
  const left = async () => (await one('SELECT count(*)::int n FROM refresh_tokens WHERE user_id = $1', [s.id])).n;
  await family('NOT');
  await purgeJob();
  assert.equal(await left(), 2); // the old one is still needed, to notice if it was stolen
  await family('');
  await pool.query(`UPDATE auth_tokens SET expires_at = now() - interval '1 second' WHERE user_id = $1`, [s.id]);
  await purgeJob();
  assert.equal(await left(), 0);
  assert.equal((await one('SELECT count(*)::int n FROM auth_tokens WHERE user_id = $1', [s.id])).n, 0);
});

/** A student with something in every table. */
async function busyStudent() {
  const { s, id: resumeId } = await processed();
  await startInterview(s, { resumeId });
  await runJobs();
  const { id, turn } = (await active(s)).body;
  while ((await active(s)).status === 200) await say(s, id, LONG);
  await pool.query(`INSERT INTO score_disputes (turn_id, user_id, reason) VALUES ($1, $2, 'Too low')`, [turn.id, s.id]);
  await upload(s); // a second file, still waiting in quarantine
  return s;
}

test('a deleted account leaves no rows and no files, and nobody else is touched', async () => {
  storage.files.clear();
  const [s, other] = [await busyStudent(), await busyStudent()];
  for (const [table, n] of Object.entries(await rowsOf(s))) assert.ok(n > 0, `the test puts nothing in ${table}`);
  assert.equal(storage.files.size, 4);
  const otherBefore = await rowsOf(other);

  await askDeletion(s);
  await older('users', 'deletion_requested_at', s.id, 6.99);
  await purgeJob();
  assert.ok(await exists(s)); // the 7 days are not over
  await older('users', 'deletion_requested_at', s.id, 0.02);

  // Storage is down: the account must stay, or its files would be lost track of.
  storage.down = true;
  await assert.rejects(purgeJob(), /clean-up steps failed/);
  assert.ok(Object.values(await rowsOf(s)).every((n) => n > 0));
  storage.down = false;

  await Promise.all([purgeJob(), purgeJob()]);
  await purgeJob();
  assert.deepEqual(new Set(Object.values(await rowsOf(s))), new Set([0]));
  assert.equal(storage.files.size, 2);
  assert.deepEqual(await rowsOf(other), otherBefore);

  await runResumes(); // the deleted student's waiting upload
  assert.equal(storage.files.size, 2);
  assert.equal((await api('GET', '/me', { access: s.access })).code, 'UNAUTHENTICATED');
  assert.equal((await login(s.email)).code, 'INVALID_CREDENTIALS');
});

test('one account that cannot be deleted does not hold up the others', async () => {
  const { s: withFile } = await processed();
  const without = await student();
  for (const s of [withFile, without]) {
    await askDeletion(s);
    await older('users', 'deletion_requested_at', s.id, 8);
  }
  storage.down = true;
  await assert.rejects(purgeJob());
  assert.deepEqual([await exists(withFile), await exists(without)], [true, false]);
});

test('an account is checked again right before it is deleted', async () => {
  // As if the purge had just picked them, and then the student cancelled or verified their email.
  const { s, id } = await processed();
  await deleteForever(s.id);
  assert.ok(await exists(s));
  assert.ok(storage.files.has(`resumes/${id}.pdf`));
});

test('cancelling at the last moment keeps everything or nothing', async () => {
  for (let i = 0; i < 5; i++) {
    const { s, id } = await processed();
    await askDeletion(s);
    await older('users', 'deletion_requested_at', s.id, 8);
    await Promise.all([api('POST', '/me/deletion/cancel', { access: s.access }), purgeJob()]);
    const file = storage.files.has(`resumes/${id}.pdf`);
    assert.equal(await exists(s), file);
  }
});

test('an account deleted while the worker is busy with it leaves nothing behind', async (t) => {
  const s = await student();
  const { body } = await upload(s);
  const { s: talking, id, turn } = await interviewing();
  await send(talking, id, turn.id);
  const [resume] = await boss.fetch('resume.process');
  const [message] = await boss.fetch('turn.message');

  // Both accounts disappear while the AI is thinking.
  const real = fakeAi.generate;
  t.mock.method(fakeAi, 'generate', async (task, input) => {
    for (const x of [s, talking]) {
      await pool.query(`UPDATE users SET deletion_requested_at = now() - interval '8 days' WHERE id = $1`, [x.id]);
    }
    await purgeJob();
    return real(task, input);
  });
  await Promise.allSettled([resumeJob(resume.data), turnJob(message.data)]);
  // The retry finds nothing to do and ends quietly.
  await resumeJob(resume.data);
  await turnJob(message.data);
  assert.deepEqual(new Set(Object.values({ ...(await rowsOf(s)), t: Math.max(...Object.values(await rowsOf(talking))) })), new Set([0]));
  assert.ok(![...storage.files.keys()].some((key) => key.includes(body.id)));
});
