import { api, boss, pool, start, stop, student } from './helpers.js';
import {
  act, active, HANDLERS, interviewing, interviewsUsed, lateBy, LONG, one, report, runJobs, say, send, sessionRow,
  startInterview, turnRow,
} from './interviewHelpers.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';

before(async () => {
  await start();
  await pool.query(
    `INSERT INTO questions (role, difficulty, topic, text, hint, source)
     SELECT 'Backend developer', 'easy', 'T' || n, 'Bank question ' || n, 'Hint ' || n, 'admin' FROM generate_series(1, 60) n`,
  );
});
after(stop);

const statuses = (replies) => replies.map((r) => r.status).sort();

test('a double-clicked Start makes one interview', async () => {
  const s = await student();
  const replies = await Promise.all([1, 2, 3].map(() => startInterview(s)));
  assert.deepEqual(statuses(replies), [202, 409, 409]);
  const { id } = replies.find((r) => r.status === 202).body;
  for (const r of replies.filter((x) => x.status === 409)) assert.equal(r.body.error.session.id, id);
  assert.equal(await interviewsUsed(s), 1);
  await runJobs();
});

test('the same message twice is saved once; two different messages at once: the first wins', async () => {
  const { s, id, turn } = await interviewing();
  const same = randomUUID();
  assert.deepEqual(statuses(await Promise.all([1, 2, 3].map(() => send(s, id, turn.id, LONG, same)))), [202, 202, 202]);
  assert.equal((await send(s, id, turn.id)).code, 'TURN_BUSY');
  assert.equal((await one('SELECT count(*)::int n FROM turn_messages WHERE turn_id = $1', [turn.id])).n, 1);
  await runJobs();
  assert.equal((await send(s, id, turn.id, LONG, same)).status, 202); // a very late retry
  assert.equal((await send(s, id, turn.id)).code, 'TURN_NOT_ACTIVE'); // an old tab

  const next = (await active(s)).body.turn;
  const replies = await Promise.all([send(s, id, next.id, 'one'), send(s, id, next.id, 'two')]);
  assert.deepEqual(statuses(replies), [202, 409]);
  assert.equal(replies.find((r) => r.status === 409).code, 'TURN_BUSY');
  await runJobs();
});

test('every job can run twice, even at the same moment', async () => {
  const s = await student();
  const { body } = await startInterview(s);
  const twice = async (name) => {
    const [job] = await boss.fetch(name);
    await Promise.all([HANDLERS[name](job.data), HANDLERS[name](job.data)]);
    await HANDLERS[name](job.data);
    await boss.complete(name, job.id);
  };
  await twice('interview.prepare');
  assert.equal((await one('SELECT count(*)::int n FROM turns WHERE session_id = $1', [body.id])).n, 5);

  for (const text of ['Give me a hint', LONG]) {
    await send(s, body.id, (await active(s)).body.turn.id, text);
    await twice('turn.message');
  }
  const first = await one('SELECT * FROM turns WHERE session_id = $1 AND main_no = 1 AND followup_no = 0', [body.id]);
  assert.deepEqual([first.status, first.side_messages, first.hint_penalty], ['evaluated', 1, 1]);
  const { rows } = await pool.query('SELECT sender, kind FROM turn_messages WHERE turn_id = $1 ORDER BY created_at', [first.id]);
  assert.deepEqual(rows.map((r) => r.kind), ['hint', 'reply', 'answer']);

  while ((await active(s)).status === 200) {
    await send(s, body.id, (await active(s)).body.turn.id, 'skip');
    await twice('turn.message');
  }
  await twice('interview.report');
  const calls = await one(`SELECT count(*)::int n FROM ai_calls WHERE user_id = $1 AND task = 'report'`, [s.id]);
  assert.ok(calls.n <= 2);
  assert.ok((await report(s, body.id)).body.report);
});

test('discarding while the AI is scoring drops its result', async () => {
  const { s, id, turn } = await interviewing();
  await send(s, id, turn.id);
  await act(s, id, 'discard');
  await runJobs();
  assert.equal((await sessionRow(id)).status, 'discarded');
  assert.equal((await turnRow(turn.id)).raw_score, null);
});

test('a job that keeps crashing goes to turn.failed, so the turn does not wait for ever', async () => {
  const { s, id, turn } = await interviewing();
  await send(s, id, turn.id);
  const [job] = await boss.fetch('turn.message');
  await pool.query('UPDATE pgboss.job SET retry_limit = 0 WHERE id = $1', [job.id]);
  await boss.fail('turn.message', job.id);
  await runJobs();
  const view = (await active(s)).body;
  assert.deepEqual([view.turn.id, view.turn.status], [turn.id, 'active']);
  assert.match(view.turn.messages.at(-1).text, /send your answer again/);
});

test('two polls of a timed-out question move on once', async () => {
  const { s, id } = await interviewing();
  await lateBy(id, 31);
  const views = await Promise.all([1, 2, 3, 4].map(() => active(s)));
  assert.deepEqual(views.map((v) => v.body.turn.questionNumber), [2, 2, 2, 2]);
});

test("another student's interview is a 404", async () => {
  const { s, id, turn } = await interviewing();
  const other = await interviewing();
  const tries = [
    report(other.s, id), act(other.s, id, 'continue'), act(other.s, id, 'discard'),
    send(other.s, id, turn.id), send(other.s, other.id, turn.id), send(s, id, other.turn.id), report(s, 'nonsense'),
  ];
  for (const res of await Promise.all(tries)) assert.deepEqual([res.status, res.code], [404, 'NOT_FOUND']);
  assert.equal((await active(s)).body.turn.id, turn.id);
  assert.deepEqual((await api('GET', '/interviews', { access: other.s.access })).body.items.map((i) => i.id), [other.id]);
});

test('best score and times seen are kept for bank questions', async () => {
  const { s, id, turn } = await interviewing();
  await say(s, id, LONG);
  const { question_id } = await turnRow(turn.id);
  const h = await one('SELECT times_seen, best_score FROM user_question_history WHERE user_id = $1 AND question_id = $2', [s.id, question_id]);
  assert.deepEqual([h.times_seen, Number(h.best_score)], [1, 7]);
});

test('random requests and jobs at the same time never break the rules', async () => {
  const students = [await student(), await student(), await student()]; // one by one: they share one email inbox
  const bad = [];
  const start = Date.now();
  let finished = false;
  // At least 6 seconds, and on a busy computer until one interview has been played to the end.
  const running = () => Date.now() < start + 6000 || (!finished && Date.now() < start + 40_000);
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  const click = async (s) => {
    while (running()) {
      const view = (await active(s)).body;
      const texts = [LONG, 'short', 'skip', 'hint please', 'I don’t understand'];
      const res = await pick([
        () => startInterview(s),
        () => (view ? act(s, view.id, Math.random() < 0.1 ? 'discard' : 'continue') : active(s)),
        () => (view ? lateBy(view.id, pick([-10, 3, 20, 31])).then(() => active(s)) : active(s)),
        ...Array(5).fill(() => (view?.turn ? send(s, view.id, view.turn.id, pick(texts)) : active(s))),
      ])();
      if (res.status >= 500) bad.push(res.body);
      if (Math.random() < 0.2) await pool.query('UPDATE usage_daily SET interviews = 0, ai_calls = 0 WHERE user_id = $1', [s.id]);
    }
  };
  const work = async () => {
    while (running()) {
      await runJobs();
      finished ||= (await one(`SELECT count(*)::int n FROM interview_sessions WHERE status = 'completed' AND user_id = ANY($1)`, [students.map((s) => s.id)])).n > 0;
    }
  };
  await Promise.all([...students.flatMap((s) => [click(s), click(s)]), work(), work()]);
  await runJobs();

  assert.deepEqual(bad, []);
  const played = await one(`SELECT count(*) FILTER (WHERE status = 'completed')::int done, count(*)::int n
    FROM interview_sessions WHERE user_id = ANY($1)`, [students.map((s) => s.id)]);
  assert.ok(played.done > 0 && played.n > 3, JSON.stringify(played));
  const broken = await pool.query(
    `SELECT s.id, s.status FROM interview_sessions s WHERE s.user_id = ANY($1) AND (
       (s.status = 'completed' AND s.report IS NULL)
       OR (s.status = 'completed' AND EXISTS (SELECT 1 FROM turns t WHERE t.session_id = s.id AND t.status IN ('pending', 'active', 'evaluating')))
       OR (s.status = 'in_progress' AND NOT EXISTS (SELECT 1 FROM turns t WHERE t.session_id = s.id AND t.status IN ('active', 'evaluating')))
       OR EXISTS (SELECT 1 FROM turns t WHERE t.session_id = s.id AND t.status = 'evaluating' AND s.status = 'in_progress')
       OR EXISTS (SELECT 1 FROM turns t WHERE t.session_id = s.id AND t.side_messages > 2))`,
    [students.map((s) => s.id)],
  );
  assert.deepEqual(broken.rows, []);
});
