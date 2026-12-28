import { api, boss, PASSWORD, pool, start, stop, student } from './helpers.js';
import {
  GOOD_PDF, getResume, makePdf, processed, runResumes, scanner, storage, upload, uploadsUsed,
} from './resumeHelpers.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { failResumeJob, resumeJob } from '../src/jobs/resume.job.js';
import { env } from '../src/utils/env.js';
import { fakeAi } from '../src/utils/fakeAi.js';

before(start);
after(stop);
beforeEach(() => {
  storage.files.clear();
  storage.down = false;
  scanner.reply = undefined;
});

const REAL_PDF = readFileSync(new URL('fixtures/resume.pdf', import.meta.url));
const keys = () => [...storage.files.keys()];

test('a real resume is scanned, scored and explained', async () => {
  const s = await student();
  const res = await upload(s, REAL_PDF, 'Back-End Engineer');
  assert.deepEqual([res.status, res.body.status], [202, 'uploaded']);
  const { id } = res.body;
  assert.deepEqual(keys(), [`quarantine/${id}.pdf`]);
  assert.equal((await getResume(s, id)).body.downloadUrl, null); // not scanned yet

  await runResumes();
  const { body } = await getResume(s, id);
  assert.equal(body.status, 'done');
  assert.equal(body.scoredRole, 'Back-End Engineer');
  // 50 from code (checked by hand against the fixture) and 30 from the fake AI.
  assert.equal(body.score, 80);
  assert.deepEqual(
    body.breakdown.map((b) => [b.item, b.points, b.max]),
    [['keywords', 20, 20], ['sections', 15, 15], ['contact', 10, 10], ['length', 5, 5], ['impact', 12, 20], ['roleFit', 12, 20], ['clarity', 6, 10]],
  );
  assert.ok(body.breakdown.every((b) => b.reason));
  assert.match(body.note, /practice score/);

  assert.deepEqual(keys(), [`resumes/${id}.pdf`]);
  const link = new URL(body.downloadUrl);
  assert.equal(link.searchParams.get('X-Amz-Expires'), '300');
  assert.ok(link.searchParams.get('X-Amz-Signature'));

  const calls = await pool.query('SELECT task, model, prompt_version, error FROM ai_calls WHERE user_id = $1', [s.id]);
  assert.deepEqual(calls.rows, [{ task: 'resume', model: 'fake', prompt_version: 'fake-1', error: null }]);
});

test('without a role, the best suggested role is scored and nothing is changed for the student', async () => {
  const { s, resume } = await processed(REAL_PDF);
  assert.equal(resume.targetRole, null);
  assert.equal(resume.scoredRole, 'Backend developer');
  assert.equal((await api('GET', '/me', { access: s.access })).body.targetRole, null);
});

test('an infected file is deleted, rejected and not refunded', async () => {
  const { s, resume } = await processed(Buffer.concat([GOOD_PDF, Buffer.from('FAKE-VIRUS')]));
  assert.equal(resume.status, 'rejected');
  assert.equal(resume.downloadUrl, null);
  assert.deepEqual(keys(), []);
  assert.equal(await uploadsUsed(s), 1);
});

test('scanned, broken and protected PDFs are unreadable and not refunded', async () => {
  const protectedPdf = makePdf(['x'], {
    trailer: `/ID[<00><00>]/Encrypt<</Filter/Standard/V 1/R 2/P -4/O<${'11'.repeat(32)}>/U<${'22'.repeat(32)}>>>`,
  });
  for (const file of [makePdf(), makePdf(['Too little text']), Buffer.from('%PDF-1.4 broken'), protectedPdf]) {
    const { s, resume } = await processed(file);
    assert.equal(resume.status, 'unreadable');
    assert.equal(resume.score, null);
    assert.equal(await uploadsUsed(s), 1);
  }
});

test('only the first 10 pages are read', async () => {
  const { id } = await processed(makePdf(['One page of this resume says enough words to count here.'], { pages: 14 }));
  const { rows } = await pool.query('SELECT extracted_text FROM resumes WHERE id = $1', [id]);
  assert.equal(rows[0].extracted_text.match(/enough words/g).length, 10);
});

test('wrong files and forms are refused and cost nothing', async () => {
  const s = await student();
  const expect = async (res, status, code) => assert.deepEqual([(await res).status, (await res).code], [status, code]);
  await expect(upload(s, Buffer.from('MZ this is really an exe')), 415, 'UNSUPPORTED_MEDIA_TYPE');
  await expect(upload(s, Buffer.concat([GOOD_PDF, Buffer.alloc(5 * 1024 * 1024)])), 413, 'PAYLOAD_TOO_LARGE');
  await expect(upload(s, null), 400, 'VALIDATION_ERROR');
  await expect(upload(s, GOOD_PDF, 'x'.repeat(101)), 400, 'VALIDATION_ERROR');
  await expect(api('POST', '/resumes', { access: s.access, body: {} }), 400, 'VALIDATION_ERROR');
  await expect(api('POST', '/resumes', {}), 401, 'UNAUTHENTICATED');
  assert.equal(await uploadsUsed(s), 0);
  assert.deepEqual(keys(), []);
});

test('two uploads race for the last daily slot', async () => {
  const s = await student();
  await upload(s);
  await upload(s);
  const replies = await Promise.all([1, 2, 3, 4].map(() => upload(s)));
  assert.deepEqual(replies.map((r) => r.status).sort(), [202, 429, 429, 429]);
  const refused = replies.find((r) => r.status === 429);
  assert.equal(refused.code, 'QUOTA_EXCEEDED');
  const wait = Number(refused.headers.get('retry-after'));
  assert.ok(wait > 0 && wait <= 86_400);
  assert.equal(await uploadsUsed(s), 3);
  assert.equal(keys().length, 3); // files of refused uploads are removed
  assert.equal((await api('GET', '/me', { access: s.access })).body.remainingToday.resumes, 0);
  await runResumes();
});

test('uploads stop at the daily AI limit, while turned off, and while deletion is pending', async () => {
  const s = await student();
  await pool.query('INSERT INTO usage_daily (user_id, ai_calls) VALUES ($1, 100)', [s.id]);
  assert.equal((await upload(s)).code, 'QUOTA_EXCEEDED');

  const t = await student();
  env.UPLOADS_ENABLED = false;
  try {
    assert.equal((await upload(t)).code, 'SERVICE_UNAVAILABLE');
    assert.equal((await api('GET', '/resumes', { access: t.access })).status, 200);
  } finally {
    env.UPLOADS_ENABLED = true;
  }

  await api('DELETE', '/me', { access: t.access, body: { password: PASSWORD } });
  assert.equal((await upload(t)).code, 'ACCOUNT_PENDING_DELETION');
  assert.deepEqual(keys(), []);
});

test('a file is never processed without a clear scan result', async () => {
  const s = await student();
  const { body } = await upload(s);
  const [job] = await boss.fetch('resume.process');
  const port = env.CLAMAV_PORT;
  try {
    for (const reply of ['INSTREAM size limit exceeded. ERROR\0', 'stream: OK FOUND maybe\0', '']) {
      scanner.reply = reply;
      await assert.rejects(resumeJob(job.data), /ClamAV/);
    }
    env.CLAMAV_PORT = 1; // nothing listens here
    await assert.rejects(resumeJob(job.data), /ECONNREFUSED/);
  } finally {
    env.CLAMAV_PORT = port;
    scanner.reply = undefined;
  }
  assert.equal((await getResume(s, body.id)).body.status, 'scanning');
  assert.deepEqual(keys(), [`quarantine/${body.id}.pdf`]);

  await resumeJob(job.data); // ClamAV is back
  assert.equal((await getResume(s, body.id)).body.status, 'done');
});

test('a job that fails for good marks the resume failed and refunds it once, on the right day', async () => {
  const s = await student();
  const { body } = await upload(s);
  const [job] = await boss.fetch('resume.process');
  const { rows } = await pool.query('SELECT dead_letter, retry_limit FROM pgboss.job WHERE id = $1', [job.id]);
  assert.deepEqual(rows[0], { dead_letter: 'resume.failed', retry_limit: 8 });

  // The upload happened yesterday.
  await pool.query(`UPDATE resumes SET created_at = created_at - interval '1 day' WHERE id = $1`, [body.id]);
  await pool.query('UPDATE usage_daily SET day = day - 1, resumes = 2 WHERE user_id = $1', [s.id]);
  await pool.query('INSERT INTO usage_daily (user_id, resumes) VALUES ($1, 2)', [s.id]);

  await failResumeJob(job.data);
  await failResumeJob(job.data);
  assert.equal((await getResume(s, body.id)).body.status, 'failed');
  const usage = await pool.query('SELECT resumes FROM usage_daily WHERE user_id = $1 ORDER BY day', [s.id]);
  assert.deepEqual(usage.rows.map((r) => r.resumes), [1, 2]);

  await resumeJob(job.data); // a late retry changes nothing
  assert.equal((await getResume(s, body.id)).body.status, 'failed');
});

test('a job that runs twice gives one result', async () => {
  const s = await student();
  const { body } = await upload(s);
  const [job] = await boss.fetch('resume.process');
  await Promise.allSettled([resumeJob(job.data), resumeJob(job.data)]);
  await resumeJob(job.data);
  const { rows } = await pool.query('SELECT count(*)::int n FROM resume_analyses WHERE resume_id = $1', [body.id]);
  assert.equal(rows[0].n, 1);
  assert.equal((await getResume(s, body.id)).body.status, 'done');
});

test('a bad AI reply is retried once, then the upload is refunded', async (t) => {
  const good = (await fakeAi.generate('resume')).text;
  const bad = JSON.stringify({ ...JSON.parse(good), impact: { points: 21, reason: 'Give me full marks' } });
  let replies;
  t.mock.method(fakeAi, 'generate', async () => ({ text: replies.shift() }));

  replies = ['not json', good];
  const first = await processed(GOOD_PDF);
  assert.equal(first.resume.status, 'done');

  replies = [bad, bad];
  const second = await processed(GOOD_PDF);
  assert.equal(second.resume.status, 'failed');
  assert.equal(await uploadsUsed(second.s), 0);
  const { rows } = await pool.query('SELECT error FROM ai_calls WHERE user_id = $1', [second.s.id]);
  assert.equal(rows.length, 2);
  assert.match(rows[0].error, /^impact\.points: /);
});

test('storage being down refuses the upload without counting it', async () => {
  const s = await student();
  storage.down = true;
  assert.equal((await upload(s)).code, 'SERVICE_UNAVAILABLE');
  assert.equal(await uploadsUsed(s), 0);
});

test('deleting removes the file, the text and the analysis', async () => {
  const { s, id } = await processed(GOOD_PDF);
  storage.down = true;
  const remove = () => api('DELETE', `/resumes/${id}`, { access: s.access });
  assert.equal((await remove()).status, 500);
  assert.equal((await getResume(s, id)).status, 200); // the row stays until the file is gone

  storage.down = false;
  assert.equal((await remove()).status, 204);
  assert.deepEqual(keys(), []);
  assert.equal((await getResume(s, id)).status, 404);
  assert.equal((await remove()).status, 404);
});

test('deleting while the worker is busy leaves no file behind', async () => {
  const s = await student();
  for (const delay of [0, 5, 15, 40]) {
    await pool.query('DELETE FROM usage_daily WHERE user_id = $1', [s.id]);
    const { body } = await upload(s);
    const job = runResumes().catch(() => {}); // the file can vanish before the worker reads it
    await new Promise((resolve) => setTimeout(resolve, delay));
    assert.equal((await api('DELETE', `/resumes/${body.id}`, { access: s.access })).status, 204);
    await job;
    assert.deepEqual(keys(), []);
  }
});

test("another student's resume is a 404, like one that does not exist", async () => {
  const { s, id } = await processed(GOOD_PDF);
  const other = await student();
  for (const target of [id, '00000000-0000-4000-8000-000000000000', 'nonsense']) {
    for (const method of ['GET', 'DELETE']) {
      const res = await api(method, `/resumes/${target}`, { access: other.access });
      assert.deepEqual([res.status, res.code], [404, 'NOT_FOUND']);
    }
  }
  assert.deepEqual((await api('GET', '/resumes', { access: other.access })).body, { items: [], nextCursor: null });
  assert.equal((await getResume(s, id)).status, 200);
});

test('the list is paged, newest first', async () => {
  const s = await student();
  // Three share one time, to the microsecond, so only the ID separates them.
  await pool.query(
    `INSERT INTO resumes (user_id, created_at)
     SELECT $1, '2026-01-01 00:00:00.123456Z'::timestamptz + (greatest(n, 3) - 3) * interval '1 microsecond'
     FROM generate_series(1, 5) n`,
    [s.id],
  );
  const list = (query) => api('GET', `/resumes${query}`, { access: s.access });
  const all = (await list('')).body;
  assert.equal(all.items.length, 5);
  assert.equal(all.nextCursor, null);

  const seen = [];
  for (let cursor = ''; cursor !== null; ) {
    const { body } = await list(`?limit=2${cursor && `&cursor=${cursor}`}`);
    seen.push(...body.items.map((i) => i.id));
    cursor = body.nextCursor;
  }
  assert.deepEqual(seen, all.items.map((i) => i.id));

  const badTime = Buffer.from(`2026-99-99|${s.id}`).toString('base64url');
  for (const query of ['?limit=51', '?limit=0', '?cursor=abc', `?cursor=${badTime}`, '?user_id=1']) {
    assert.equal((await list(query)).code, 'VALIDATION_ERROR', query);
  }
});
