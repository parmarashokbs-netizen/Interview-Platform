import { api, PASSWORD, pool, start, stop, student } from './helpers.js';
import {
  act, active, away, interviewing, interviewsUsed, lateBy, LONG, one, report, runJobs, say, send, sessionRow,
  startInterview, turnRow,
} from './interviewHelpers.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { after, before, test } from 'node:test';
import { STARTER_QUESTIONS } from '../src/db/starterQuestions.js';
import { fakeAi } from '../src/utils/fakeAi.js';
import { ROLE_NAMES } from '../src/utils/roles.js';

const seed = () => spawnSync(process.execPath, ['src/db/seed.js'], { encoding: 'utf8' });

before(async () => {
  await start();
  assert.match(seed().stdout, /^120 starter/);
});
after(stop);

const answerWith = (score, ask = false) => ({
  label: 'answer',
  score,
  feedback: { strengths: ['Clear'], gaps: [], advice: 'Practise.' },
  followUp: ask ? { ask, question: `Why is that, at ${score}?`, hint: 'Look deeper.', topic: 'Depth' } : { ask },
});
/** Makes the AI's `message` replies come from this list, in order. An Error in the list is thrown. */
function script(t, replies) {
  const real = fakeAi.generate;
  const seen = [];
  t.mock.method(fakeAi, 'generate', async (task, input) => {
    if (task !== 'message') return real(task, input);
    seen.push(input);
    const next = replies.shift();
    if (next instanceof Error) throw next;
    return { text: JSON.stringify(next) };
  });
  return seen;
}

test('the starter bank covers every role and can be loaded twice', async () => {
  assert.deepEqual(Object.keys(STARTER_QUESTIONS), ROLE_NAMES);
  assert.equal(seed().status, 0);
  const { rows } = await pool.query('SELECT role, difficulty, count(*)::int n FROM questions GROUP BY 1, 2');
  assert.equal(rows.length, 24);
  assert.ok(rows.every((r) => r.n === 5));
});

test('a full interview, from start to report', async (t) => {
  const seen = script(t, [
    answerWith(8, true), answerWith(6, true), answerWith(10, true), // question 1 and its 2 follow-ups; the third is not asked
    answerWith(3, true), // question 2: too low for a follow-up
    { label: 'skip' },
    { label: 'hint' }, answerWith(8), // question 4
    answerWith(5),
  ]);
  const { s, id, turn } = await interviewing({ role: 'Back-End Engineer' });
  assert.equal(turn.questionNumber, 1);
  assert.ok(turn.remainingMs > 175_000 && turn.remainingMs <= 180_000);

  const steps = [];
  let view;
  for (let i = 0; i < 8; i++) {
    view = await say(s, id, LONG);
    if (!view) break;
    steps.push([view.turn.questionNumber, view.turn.isFollowUp]);
    assert.doesNotMatch(JSON.stringify(view), /score|feedback|penalty|strengths/i);
  }
  assert.deepEqual(steps, [[1, true], [1, true], [2, false], [3, false], [4, false], [4, false], [5, false]]);
  assert.equal(view, ''); // 204: nothing unfinished

  const { body } = await report(s, id);
  assert.equal(body.role, 'Backend developer');
  assert.equal(body.status, 'completed');
  // (avg(8, 6, 10) + 3 + 0 + (8 - 1) + 5) / 5
  assert.equal(body.overallScore, 4.6);
  assert.deepEqual(
    body.turns.map((x) => [x.questionNumber, x.followUpNumber, x.status, x.rawScore, x.hintPenalty, x.finalScore]),
    [[1, 0, 'evaluated', 8, 0, 8], [1, 1, 'evaluated', 6, 0, 6], [1, 2, 'evaluated', 10, 0, 10],
      [2, 0, 'evaluated', 3, 0, 3], [3, 0, 'skipped', 0, 0, 0], [4, 0, 'evaluated', 8, 1, 7], [5, 0, 'evaluated', 5, 0, 5]],
  );
  assert.deepEqual(body.turns[0].feedback.strengths, ['Clear']);
  assert.ok(body.report.summary);

  // The AI is never told about later questions, hints given, penalties or scores.
  assert.equal(seen[0].earlierQuestions.length, 0);
  assert.equal(seen.at(-1).earlierQuestions.length, 6);
  assert.doesNotMatch(JSON.stringify(seen), /score|penalty|late/i);
  for (const later of body.turns.slice(3)) assert.ok(!JSON.stringify(seen[0]).includes(later.text));
});

test('an unfinished interview never shows its questions', async () => {
  const { s, id } = await interviewing();
  const { body } = await report(s, id);
  assert.deepEqual(Object.keys(body), ['id', 'role', 'difficulty', 'status', 'overallScore', 'createdAt', 'endedAt', 'report']);
  const view = (await active(s)).body;
  const { rows } = await pool.query('SELECT question_text, hint_text, status FROM turns WHERE session_id = $1', [id]);
  assert.equal(rows.length, 5);
  for (const r of rows) {
    assert.ok(!JSON.stringify(view).includes(JSON.stringify(r.hint_text).slice(1, -1)));
    if (r.status === 'pending') assert.ok(!JSON.stringify(view).includes(r.question_text));
  }
});

test('questions, hints and off-topic messages: 2 per turn, then only an answer or a skip', async (t) => {
  const seen = script(t, [
    { label: 'hint' }, { label: 'hint' }, // the second hint costs nothing more
    { label: 'clarify', reply: 'No.' }, answerWith(9), // clarify is not allowed now, so the AI is asked again
  ]);
  const { s, id, turn } = await interviewing();
  const { hint_text } = await turnRow(turn.id);

  let view = await say(s, id, 'Give me a hint');
  assert.equal(view.turn.id, turn.id);
  assert.equal(view.turn.messages.at(-1).text, hint_text);
  assert.equal(view.turn.hintsLeft, 0);
  assert.ok(view.turn.remainingMs <= turn.remainingMs);
  view = await say(s, id, 'Another hint');
  assert.match(view.turn.messages.at(-1).text, /already given/);

  view = await say(s, id, 'What do you mean?');
  assert.deepEqual(seen.map((i) => i.answerOnly), [false, false, true, true]);
  assert.equal(view.turn.questionNumber, 2);
  assert.match(view.turn.messages[0].text, /let’s continue/);
  const row = await turnRow(turn.id);
  assert.deepEqual([row.side_messages, row.hint_penalty, Number(row.final_score)], [2, 1, 8]);
});

test('late answers', async (t) => {
  // Half a second either side of the 5 and 30 second limits, because each request takes a moment.
  const cases = [[-1, 202, 0, 8], [4.5, 202, 0, 8], [5.5, 202, 20, 6.4], [29.5, 202, 20, 6.4], [30.5, 409, 0, 0]];
  for (const [late, status, penalty, final] of cases) {
    script(t, [answerWith(8)]);
    const { s, id, turn } = await interviewing();
    await lateBy(id, late);
    const res = await send(s, id, turn.id);
    assert.equal(res.status, status, `${late}s late`);
    if (status === 409) assert.equal(res.code, 'TURN_TIMED_OUT');
    await runJobs();
    const row = await turnRow(turn.id);
    assert.deepEqual([row.status, row.late_penalty_pct, Number(row.final_score)], [status === 409 ? 'timed_out' : 'evaluated', penalty, final]);
    assert.equal((await active(s)).body.turn.questionNumber, 2);
    t.mock.restoreAll();
  }
});

test('a question sent after the deadline gets no reply', async () => {
  const { s, id, turn } = await interviewing();
  await lateBy(id, 2);
  const view = await say(s, id, 'I don’t understand');
  assert.equal(view.turn.questionNumber, 2);
  const row = await turnRow(turn.id);
  assert.deepEqual([row.status, Number(row.final_score), row.side_messages], ['timed_out', 0, 0]);
});

test('the clock stops while the AI works, and restarts with the time that was left', async () => {
  const { s, id, turn } = await interviewing();
  await lateBy(id, -50); // 50 seconds left
  await send(s, id, turn.id, 'I don’t understand');
  await pool.query(`UPDATE turns SET deadline_at = deadline_at - interval '10 minutes' WHERE id = $1`, [turn.id]);
  const waiting = (await active(s)).body.turn;
  assert.equal(waiting.status, 'evaluating');
  assert.ok(waiting.remainingMs > 48_000 && waiting.remainingMs <= 50_000);
  await runJobs();
  const back = (await active(s)).body.turn;
  assert.equal(back.status, 'active');
  assert.ok(back.remainingMs > 48_000 && back.remainingMs <= 50_000, `${back.remainingMs}`);
});

test('two timeouts in a row pause the interview; continuing starts the next question', async () => {
  const { s, id } = await interviewing();
  await lateBy(id, 31);
  let view = (await active(s)).body;
  assert.equal(view.turn.questionNumber, 2);
  await lateBy(id, 31);
  view = (await active(s)).body;
  assert.deepEqual([view.status, view.turn], ['abandoned', null]);
  assert.equal((await active(s)).body.status, 'abandoned'); // looking does not start the clock

  const back = await act(s, id, 'continue');
  assert.equal(back.status, 200);
  assert.deepEqual([back.body.status, back.body.turn.questionNumber], ['in_progress', 3]);
  assert.ok(back.body.turn.remainingMs > 175_000);
  assert.equal((await act(s, id, 'continue')).body.turn.id, back.body.turn.id); // nothing changes

  // The count started again, and an answer in between also resets it.
  await lateBy(id, 31);
  assert.equal((await active(s)).body.turn.questionNumber, 4);
  await say(s, id, 'skip');
  await lateBy(id, 31);
  assert.equal(await (await active(s)).body, ''); // the last question timed out: finished
  assert.equal((await sessionRow(id)).status, 'completed');
});

test('30 minutes away pauses, and 24 hours away ends the interview', async () => {
  const { s, id, turn } = await interviewing();
  await away(id, 31);
  assert.equal((await send(s, id, turn.id)).code, 'TURN_TIMED_OUT');
  assert.equal((await active(s)).body.status, 'abandoned');
  const back = (await act(s, id, 'continue')).body;
  assert.equal(back.turn.questionNumber, 2); // question 1 ran out while they were away
  assert.equal((await turnRow(turn.id)).status, 'timed_out');

  await away(id, 24 * 60 + 1);
  assert.equal((await act(s, id, 'continue')).code, 'SESSION_ENDED');
  const row = await sessionRow(id);
  assert.equal(row.status, 'expired');
  assert.ok(row.ended_at);
  assert.equal((await report(s, id)).body.report, null);
  assert.equal(await interviewsUsed(s), 1); // not refunded
});

test('leaving on the last question, then coming back, finishes the interview', async () => {
  const { s, id } = await interviewing();
  for (let i = 0; i < 4; i++) await say(s, id, 'skip');
  await away(id, 40);
  const back = (await act(s, id, 'continue')).body;
  assert.deepEqual([back.status, back.turn], ['completed', null]);
  await runJobs();
  assert.equal((await report(s, id)).body.overallScore, 0);
});

test('an unfinished interview must be continued or discarded first', async () => {
  const { s, id } = await interviewing();
  const second = await startInterview(s);
  assert.deepEqual([second.status, second.code, second.body.error.session.id], [409, 'ACTIVE_SESSION_EXISTS', id]);
  assert.equal(await interviewsUsed(s), 1);
  assert.equal((await act(s, id, 'discard')).status, 204);
  assert.equal((await act(s, id, 'discard')).status, 204);
  assert.equal((await active(s)).status, 204);
  assert.equal((await act(s, id, 'continue')).code, 'SESSION_ENDED');

  assert.equal((await startInterview(s)).status, 202); // discarding does not give one back
  await runJobs();
  await act(s, (await active(s)).body.id, 'discard');
  const third = await startInterview(s);
  assert.deepEqual([third.status, third.code], [429, 'QUOTA_EXCEEDED']);
});

test('starting needs a role, valid input, and no pending deletion', async () => {
  const s = await student();
  assert.equal((await startInterview(s, { role: undefined })).code, 'VALIDATION_ERROR');
  assert.equal((await startInterview(s, { difficulty: 'extreme' })).code, 'VALIDATION_ERROR');
  assert.equal((await startInterview(s, { resumeId: s.id })).code, 'NOT_FOUND');
  const resume = await one('INSERT INTO resumes (user_id) VALUES ($1) RETURNING id', [s.id]);
  assert.equal((await startInterview(s, { resumeId: resume.id })).code, 'VALIDATION_ERROR');
  assert.equal(await interviewsUsed(s), 0);

  await api('PATCH', '/me', { access: s.access, body: { targetRole: 'devops' } });
  const { body } = await startInterview(s, { role: undefined });
  assert.equal((await sessionRow(body.id)).role, 'DevOps engineer');

  await api('DELETE', '/me', { access: s.access, body: { password: PASSWORD } });
  assert.equal((await sessionRow(body.id)).status, 'discarded');
  assert.equal((await startInterview(s)).code, 'ACCOUNT_PENDING_DELETION');
});

test('resume gaps become private questions, and the rest are new bank questions', async () => {
  const s = await student();
  const resume = await one(`INSERT INTO resumes (user_id, status) VALUES ($1, 'done') RETURNING id`, [s.id]);
  await pool.query(
    `INSERT INTO resume_analyses (resume_id, user_id, scored_role, ats_score, score_breakdown, gaps, prompt_version, model)
     VALUES ($1, $2, 'r', 1, '[]', '["Kafka", "Testing", "Linux"]', 'v', 'm')`,
    [resume.id, s.id],
  );
  const before = (await one('SELECT count(*)::int n FROM questions')).n;
  const { body } = await startInterview(s, { resumeId: resume.id });
  await runJobs();
  const { rows } = await pool.query('SELECT topic, question_id FROM turns WHERE session_id = $1 ORDER BY main_no', [body.id]);
  assert.deepEqual(rows.slice(0, 2), [{ topic: 'Kafka', question_id: null }, { topic: 'Testing', question_id: null }]);
  assert.ok(rows.slice(2).every((r) => r.question_id));
  assert.equal((await one('SELECT count(*)::int n FROM questions')).n, before);
});

test('question choice: unseen first, then AI, then the ones seen longest ago', async (t) => {
  const s = await student();
  await pool.query(
    `INSERT INTO user_question_history (user_id, question_id, last_seen_at)
     SELECT $1, id, now() - (row_number() OVER (ORDER BY id)) * interval '1 day' FROM questions
     WHERE role = 'AI engineer' AND difficulty = 'hard' ORDER BY id LIMIT 3`,
    [s.id],
  );
  const chosen = async () => {
    const { body } = await startInterview(s, { role: 'AI engineer', difficulty: 'hard' });
    await runJobs();
    const { rows } = await pool.query(
      `SELECT t.question_id IS NOT NULL AS bank, h.last_seen_at < now() - interval '1 hour' AS seen
       FROM turns t LEFT JOIN user_question_history h ON h.question_id = t.question_id AND h.user_id = t.user_id
       WHERE session_id = $1 ORDER BY main_no`,
      [body.id],
    );
    await act(s, body.id, 'discard');
    return rows.map((r) => (r.bank ? (r.seen ? 'seen' : 'new') : 'ai'));
  };
  assert.deepEqual(await chosen(), ['new', 'new', 'ai', 'ai', 'ai']);
  await pool.query('DELETE FROM usage_daily WHERE user_id = $1', [s.id]);
  t.mock.method(fakeAi, 'generate', async () => ({ text: 'broken' }));
  const second = await chosen();
  assert.equal(second.length, 5);
  assert.ok(!second.includes('ai'));
  assert.equal(second.filter((x) => x === 'seen').length, 3);
});

test('an interview that cannot be prepared is failed and refunded', async (t) => {
  t.mock.method(fakeAi, 'generate', async () => ({ text: 'broken' }));
  const s = await student();
  const { body } = await startInterview(s, { role: 'Beekeeper' }); // no bank questions, and no AI
  await runJobs();
  assert.equal((await sessionRow(body.id)).status, 'failed');
  assert.equal(await interviewsUsed(s), 0);

  // The worker never got to it: failed after 10 minutes, also refunded.
  const stuck = (await startInterview(s)).body.id;
  assert.equal((await active(s)).body.status, 'preparing');
  await pool.query(`UPDATE interview_sessions SET created_at = now() - interval '11 minutes' WHERE id = $1`, [stuck]);
  assert.equal((await active(s)).status, 204);
  await runJobs(); // too late
  assert.equal((await sessionRow(stuck)).status, 'failed');
});

test('AI failures: ask again once, then leave the turn out of the score', async (t) => {
  const down = () => new Error('AI is down');
  script(t, [down(), down(), answerWith(6), answerWith(6), answerWith(6), answerWith(6)]);
  const { s, id, turn } = await interviewing();
  await lateBy(id, 3); // almost no time left, but the failure is ours
  let view = await say(s, id, LONG);
  assert.equal(view.turn.id, turn.id);
  assert.match(view.turn.messages.at(-1).text, /send your answer again/);
  assert.ok(view.turn.remainingMs > 55_000);
  assert.equal((await turnRow(turn.id)).side_messages, 0);

  view = await say(s, id, LONG);
  assert.equal(view.turn.questionNumber, 2);
  for (let i = 0; i < 4; i++) await say(s, id, LONG);
  const { body } = await report(s, id);
  assert.deepEqual([body.turns[0].status, body.turns[0].finalScore, body.overallScore], ['evaluation_failed', null, 6]);
});

test('if nothing could be scored there is no overall score and the interview is refunded once', async (t) => {
  t.mock.method(fakeAi, 'generate', async () => ({ text: 'broken' }));
  const { s, id } = await interviewing();
  for (let i = 0; i < 10; i++) await say(s, id, LONG);
  const { body } = await report(s, id);
  assert.deepEqual([body.status, body.overallScore, body.report.summary], ['completed', null, null]);
  assert.equal(await interviewsUsed(s), 0);
});

test('without an AI summary the report still has every score', async (t) => {
  const real = fakeAi.generate;
  t.mock.method(fakeAi, 'generate', async (task, input) => (task === 'report' ? { text: '{}' } : real(task, input)));
  const { s, id } = await interviewing();
  while ((await active(s)).status === 200) await say(s, id, 'short answer');
  const { body } = await report(s, id);
  assert.deepEqual([body.overallScore, body.report], [3, { summary: null, advice: [] }]);
});
