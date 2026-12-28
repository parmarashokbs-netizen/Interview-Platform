import './setup.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { after, before, test } from 'node:test';

const { app } = await import('../src/app.js');
const { pool } = await import('../src/db/postgres.js');

let server, base;
before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.close();
  if (!pool.ended) await pool.end();
});

async function assertError(res, status, code) {
  assert.equal(res.status, status);
  const { error } = await res.json();
  assert.equal(error.code, code);
  assert.equal(error.requestId, res.headers.get('x-request-id'));
  assert.deepEqual(Object.keys(error), ['code', 'message', 'requestId']);
}

const postJson = (body) =>
  fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });

test('health is 200 with security headers', async () => {
  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ok' });
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('errors share one shape', async () => {
  await assertError(await fetch(`${base}/nope`), 404, 'NOT_FOUND');
  await assertError(await postJson('{bad'), 400, 'VALIDATION_ERROR');
  await assertError(await postJson(JSON.stringify('x'.repeat(51 * 1024))), 413, 'PAYLOAD_TOO_LARGE');
});

test('the app refuses to start with a bad setting and does not print it', () => {
  const { status, stderr } = spawnSync(process.execPath, ['src/index.js'], {
    env: { ...process.env, DATABASE_URL: 'secret-value' },
    encoding: 'utf8',
  });
  assert.equal(status, 1);
  assert.match(stderr, /DATABASE_URL/);
  assert.doesNotMatch(stderr, /secret-value/);
});

// Last, because it closes the pool.
test('health is 503 without the database', async () => {
  await pool.end();
  await assertError(await fetch(`${base}/health`), 503, 'SERVICE_UNAVAILABLE');
});
