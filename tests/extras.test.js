import { api, pool, start, stop, student } from './helpers.js';
import { act, active, away, interviewing, LONG, one, report, runJobs, say, startInterview, turnRow } from './interviewHelpers.js';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { redis } from '../src/db/redis.js';

const BANK = 'Backend developer';

before(async () => {
  await start();
  await redis.connect();
  await redis.select(13); // the rate limit tests empty number 15
  await redis.flushDb();
  await pool.query(
    `INSERT INTO questions (role, difficulty, topic, text, hint, source, created_at)
     SELECT $1, 'easy', 'Databases', 'Bank question ' || n || ' about indexes', 'SECRETHINT', 'admin', now() - n * interval '1 minute'
     FROM generate_series(1, 25) n`,
    [BANK],
  );
});
after(async () => {
  await redis.flushDb();
  redis.destroy();
  await stop();
});

const get = (s, path) => api('GET', path, { access: s.access });
const search = (s, kind, params) => get(s, `/search/${kind}?${new URLSearchParams(params)}`);
const dispute = (s, id, turnId, reason = 'I explained this well') =>
  api('POST', `/interviews/${id}/turns/${turnId}/dispute`, { access: s.access, body: { reason } });

async function admin() {
  const s = await student();
  await pool.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [s.id]);
  return s;
}

/** A student with a finished interview and its report. */
async function finished(answer = LONG) {
  const { s, id } = await interviewing();
  while ((await active(s)).status === 200) await say(s, id, answer);
  const { body } = await report(s, id);
  assert.ok(body.report);
  return { s, id, body, turns: body.turns };
}

test('every new route needs a login', async () => {
  const id = crypto.randomUUID();
  for (const [method, path] of [
    ['GET', '/search/questions?q=index'], ['GET', '/search/my-answers?q=index'], ['GET', '/analytics/me'],
    ['POST', `/interviews/${id}/turns/${id}/dispute`], ['GET', '/admin/users'], ['POST', '/admin/questions'],
    ['GET', '/admin/disputes'], ['PATCH', `/admin/disputes/${id}`],
  ]) assert.equal((await api(method, path)).status, 401, path);
});

test('only admins reach admin routes, and a removed admin loses access at once', async () => {
  const id = crypto.randomUUID();
  const routes = [['GET', '/admin/users'], ['POST', '/admin/questions'], ['GET', '/admin/disputes'], ['PATCH', `/admin/disputes/${id}`]];
  const s = await student();
  for (const [method, path] of routes) {
    assert.deepEqual([(await api(method, path, { access: s.access })).status], [403], path);
  }
  const boss = await admin();
  assert.equal((await get(boss, '/admin/users')).status, 200);
  await pool.query(`UPDATE users SET role = 'candidate' WHERE id = $1`, [boss.id]);
  assert.equal((await get(boss, '/admin/users')).code, 'FORBIDDEN'); // same access token
});

test('the user list has four fields and pages', async () => {
  const a = await admin();
  await student();
  const first = await get(a, '/admin/users?limit=1');
  assert.deepEqual(Object.keys(first.body.items[0]), ['id', 'email', 'role', 'createdAt']);
  const second = await get(a, `/admin/users?limit=1&cursor=${first.body.nextCursor}`);
  assert.equal(second.body.items[0].id, a.id);
  assert.equal(second.body.items[0].role, 'admin');
  assert.equal((await get(a, '/admin/users?cursor=nonsense')).status, 400);
});

test('an added question is stored under our role name, once, and can be asked and found', async () => {
  const a = await admin();
  const body = { role: 'DevOps', difficulty: 'hard', topic: 'Kubernetes', text: 'What happens when\na pod is evicted?', hint: 'Think of the scheduler' };
  const add = (change) => api('POST', '/admin/questions', { access: a.access, body: { ...body, ...change } });
  const added = await add();
  assert.equal(added.status, 201);
  assert.equal(added.body.role, 'DevOps engineer');
  assert.equal((await one('SELECT source FROM questions WHERE id = $1', [added.body.id])).source, 'admin');
  assert.equal((await add({ text: 'WHAT happens when\na pod is evicted?' })).code, 'VALIDATION_ERROR');
  for (const bad of [{ hint: 'x'.repeat(121) }, { difficulty: 'extreme' }, { topic: '' }, { text: 'a\0b' }, { source: 'ai' }]) {
    assert.equal((await add(bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await search(a, 'questions', { q: 'evicted pods', role: 'dev-ops' })).body.items[0].id, added.body.id);
});

test('question search shows my own history only, pages, and never gives hints', async () => {
  const { s, turns } = await finished();
  const other = await student();
  const all = [];
  for (let cursor; ; ) {
    const { body } = await search(s, 'questions', { q: 'index', role: 'back end', limit: 10, ...(cursor && { cursor }) });
    all.push(...body.items);
    if (!(cursor = body.nextCursor)) break;
  }
  assert.equal(all.length, 25);
  assert.equal(new Set(all.map((r) => r.id)).size, 25);
  const seen = all.filter((r) => r.practised);
  const asked = turns.filter((t) => t.text.startsWith('Bank question'));
  assert.ok(asked.length > 0);
  assert.deepEqual(seen.map((r) => r.text).sort(), asked.map((t) => t.text).sort());
  for (const r of seen) {
    assert.equal(r.timesSeen, 1);
    assert.equal(r.bestScore, asked.find((t) => t.text === r.text).finalScore);
  }
  const theirs = await search(other, 'questions', { q: 'index', limit: 50 });
  assert.ok(theirs.body.items.every((r) => !r.practised && r.timesSeen === 0 && r.bestScore === null));
  assert.doesNotMatch(JSON.stringify([all, theirs.body]), /SECRETHINT|hint/i);

  await pool.query('UPDATE questions SET active = false WHERE id = $1', [all[0].id]);
  assert.equal((await search(s, 'questions', { q: 'index', limit: 50 })).body.items.length, 24);
  await pool.query('UPDATE questions SET active = true WHERE id = $1', [all[0].id]);
});

test('answer search finds only my own answers, with question and score', async () => {
  const mine = await finished('Zebra partitioning splits a big table into smaller parts that are easier to manage.');
  const theirs = await finished('Zebra sharding is what the other student wrote about large tables and servers.');
  const { body } = await search(mine.s, 'my-answers', { q: 'zebra' });
  assert.ok(body.items.length >= 5);
  assert.doesNotMatch(JSON.stringify(body), /sharding/);
  assert.equal((await search(mine.s, 'my-answers', { q: 'sharding' })).body.items.length, 0);
  for (const r of body.items) {
    const turn = mine.turns.find((t) => t.id === r.turnId);
    assert.deepEqual([r.interviewId, r.question, r.finalScore], [mine.id, turn.text, turn.finalScore]);
  }
  assert.equal((await search(theirs.s, 'my-answers', { q: 'partitioning' })).body.items.length, 0);
});

test('odd search text is safe', async () => {
  const s = await student();
  for (const q of [`'; DROP TABLE users; --`, '"unclosed', '& | ! ( )', '-index', 'the', '%%', '日本語', '\\\\']) {
    for (const kind of ['questions', 'my-answers']) assert.equal((await search(s, kind, { q })).status, 200, q);
  }
  for (const params of [{}, { q: 'x' }, { q: '  x  ' }, { q: 'x'.repeat(201) }, { q: 'a\0b' }, { q: 'index', userId: s.id }]) {
    assert.equal((await search(s, 'my-answers', params)).status, 400, JSON.stringify(params));
  }
  assert.equal((await get(s, '/search/my-answers?q=ab&q=cd')).status, 400);
});

test('search is closed during an interview, also while it is paused', async () => {
  const s = await student();
  const both = async () => [(await search(s, 'questions', { q: 'index' })), (await search(s, 'my-answers', { q: 'index' }))].map((r) => r.code ?? r.status);
  const closed = ['INTERVIEW_IN_PROGRESS', 'INTERVIEW_IN_PROGRESS'];
  const { id } = (await startInterview(s)).body;
  assert.deepEqual(await both(), closed); // preparing
  await runJobs();
  assert.deepEqual(await both(), closed);
  await away(id, 31);
  assert.deepEqual(await both(), closed);
  assert.equal((await active(s)).body.status, 'abandoned');
  await away(id, 24 * 60);
  assert.deepEqual(await both(), [200, 200]); // expired by now, without waiting for the clean-up
});

test('a dispute is saved once, shows in the report, and an admin can decide it', async () => {
  const { s, id, turns } = await finished();
  const turnId = turns[0].id;
  const made = await dispute(s, id, turnId);
  assert.equal(made.status, 201);
  const again = await dispute(s, id, turnId, 'Another reason');
  assert.deepEqual([again.status, again.body], [200, made.body]);
  const status = async () => (await report(s, id)).body.turns.map((t) => t.disputeStatus);
  assert.deepEqual(await status(), ['open', ...turns.slice(1).map(() => null)]);

  const a = await admin();
  const item = (await get(a, '/admin/disputes')).body.items.find((d) => d.id === made.body.id);
  assert.deepEqual([item.question, item.answer, item.finalScore, item.reason], [turns[0].text, LONG, turns[0].finalScore, 'I explained this well']);
  const text = JSON.stringify(item);
  assert.ok(!text.includes(s.email) && !text.includes(s.id)); // the admin does not learn who it is

  const decide = (body, disputeId = made.body.id) => api('PATCH', `/admin/disputes/${disputeId}`, { access: a.access, body });
  assert.equal((await decide({ status: 'open' })).status, 400);
  assert.equal((await decide({ status: 'accepted' }, crypto.randomUUID())).status, 404);
  assert.equal((await decide({ status: 'accepted' }, 'nonsense')).status, 404);
  assert.equal((await decide({ status: 'accepted' })).status, 200);
  assert.equal((await decide({ status: 'accepted' })).status, 200); // a retry
  assert.equal((await decide({ status: 'rejected' })).code, 'DISPUTE_ALREADY_DECIDED');
  assert.equal((await status())[0], 'accepted');
  assert.ok(!(await get(a, '/admin/disputes')).body.items.some((d) => d.id === item.id));
  assert.ok((await get(a, '/admin/disputes?status=accepted')).body.items.some((d) => d.id === item.id));
  assert.equal(Number((await turnRow(turnId)).final_score), turns[0].finalScore); // the score stays
});

test('two admins deciding differently at once: one wins', async () => {
  const { s, id, turns } = await finished();
  const made = await dispute(s, id, turns[0].id);
  const a = await admin();
  const all = await Promise.all(
    ['accepted', 'rejected'].map((status) => api('PATCH', `/admin/disputes/${made.body.id}`, { access: a.access, body: { status } })),
  );
  assert.deepEqual(all.map((r) => r.status).sort(), [200, 409]);
  const winner = all.find((r) => r.status === 200).body.status;
  assert.equal((await one('SELECT status FROM score_disputes WHERE id = $1', [made.body.id])).status, winner);
});

test('ten clicks on dispute make one', async () => {
  const { s, id, turns } = await finished();
  const all = await Promise.all(Array.from({ length: 10 }, (_, i) => dispute(s, id, turns[0].id, `reason ${i}`)));
  assert.deepEqual(all.map((r) => r.status).sort(), [...Array(9).fill(200), 201]);
  assert.equal(new Set(all.map((r) => r.body.reason)).size, 1);
});

test('I can only dispute my own scored turns, once the report is ready', async () => {
  const [mine, theirs, live] = [await finished(), await finished(), await interviewing()];
  assert.equal((await dispute(mine.s, theirs.id, theirs.turns[0].id)).code, 'NOT_FOUND');
  assert.equal((await dispute(mine.s, mine.id, theirs.turns[0].id)).code, 'NOT_FOUND');
  assert.equal((await dispute(live.s, live.id, live.turn.id)).code, 'INTERVIEW_IN_PROGRESS');
  await act(live.s, live.id, 'discard');
  assert.equal((await dispute(live.s, live.id, live.turn.id)).code, 'SESSION_ENDED');
  await pool.query(`UPDATE turns SET status = 'evaluation_failed', raw_score = NULL WHERE id = $1`, [mine.turns[0].id]);
  assert.equal((await dispute(mine.s, mine.id, mine.turns[0].id)).code, 'VALIDATION_ERROR');
  assert.equal((await dispute(mine.s, mine.id, mine.turns[1].id, ' ')).status, 400);
  assert.equal((await dispute(mine.s, mine.id, mine.turns[1].id, 'x'.repeat(1001))).status, 400);
  assert.equal((await one('SELECT count(*)::int n FROM score_disputes WHERE user_id = ANY($1)', [[mine.s.id, live.s.id]])).n, 0);
});

test('statistics match the report', async () => {
  const nobody = await student();
  assert.deepEqual((await get(nobody, '/analytics/me')).body, { topics: [], interviews: [] });
  const { s, id, body } = await finished();
  // Main 1 scores 8 with a follow-up of 2, so 5; main 2 scores 10; main 3 was not scored; "SQL" and "sql" are one topic.
  await pool.query('DELETE FROM turns WHERE session_id = $1 AND NOT (main_no <= 3 AND followup_no = 0)', [id]);
  const set = (n, topic, raw) =>
    pool.query(`UPDATE turns SET topic = $3, status = CASE WHEN $4::int IS NULL THEN 'evaluation_failed' ELSE 'evaluated' END,
      raw_score = $4, hint_penalty = 0, late_penalty_pct = 0 WHERE session_id = $1 AND main_no = $2`, [id, n, topic, raw]);
  await set(1, 'SQL', 8);
  await set(2, 'sql', 10);
  await set(3, 'Caching', null);
  await pool.query(`INSERT INTO turns (session_id, user_id, main_no, followup_no, topic, question_text, hint_text, status, raw_score)
    VALUES ($1, $2, 1, 1, 'Something the AI chose', 'q', 'h', 'evaluated', 2)`, [id, s.id]);
  const stats = (await get(s, '/analytics/me')).body;
  stats.topics[0].topic = stats.topics[0].topic.toLowerCase(); // either spelling is fine
  assert.deepEqual(stats, {
    topics: [{ topic: 'sql', averageScore: 7.5, questions: 2 }],
    interviews: [{ id, role: BANK, difficulty: 'easy', overallScore: body.overallScore, endedAt: body.endedAt }],
  });
});

test('statistics are cached, per student, until the next report', async () => {
  const { s, id } = await finished();
  const read = async () => (await get(s, '/analytics/me')).body.interviews.length;
  assert.equal(await read(), 1);
  await pool.query('UPDATE interview_sessions SET overall_score = NULL WHERE id = $1', [id]);
  assert.equal(await read(), 1); // from Redis
  assert.equal((await get(await student(), '/analytics/me')).body.interviews.length, 0);
  for (const key of await redis.keys('*')) assert.ok((await redis.ttl(key)) > 0, `${key} expires`);

  await startInterview(s);
  await runJobs();
  const next = (await active(s)).body.id;
  while ((await active(s)).status === 200) await say(s, next, 'skip');
  const { body } = await get(s, '/analytics/me');
  assert.deepEqual(body.interviews.map((i) => i.id), [next]);
});

test('statistics read while a report is being saved do not stay out of date', async (t) => {
  const { s, id } = await interviewing();
  // The slow read below starts before the report and saves its result after it.
  const realSet = redis.set.bind(redis);
  let reportSaved, reached;
  const wait = new Promise((r) => (reportSaved = r));
  const atSave = new Promise((r) => (reached = r));
  t.mock.method(redis, 'set', async (key, ...rest) => {
    if (!key.startsWith('analytics:version')) { reached(); await wait; }
    return realSet(key, ...rest);
  });
  const slow = get(s, '/analytics/me');
  await atSave;
  for (let i = 0; i < 5; i++) await say(s, id, 'skip');
  reportSaved();
  assert.equal((await slow).body.interviews.length, 0);
  assert.equal((await get(s, '/analytics/me')).body.interviews.length, 1);
});

test('statistics and reports work while Redis is down', async (t) => {
  for (const name of ['get', 'set']) t.mock.method(redis, name, () => Promise.reject(new Error('down')));
  const { s } = await finished();
  assert.equal((await get(s, '/analytics/me')).body.interviews.length, 1);
});
