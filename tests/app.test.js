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

test('only our own frontend may call the API from a browser', async () => {
  const ask = (origin, method = 'OPTIONS') => fetch(`${base}/api/me`, { method, headers: { Origin: origin } });
  const ours = await ask('http://localhost:5173');
  assert.equal(ours.status, 204);
  assert.equal(ours.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  assert.match(ours.headers.get('access-control-allow-headers'), /Authorization/);
  // Errors need the header too, or the frontend cannot read them.
  const refused = await ask('http://localhost:5173', 'GET');
  assert.equal(refused.status, 401);
  assert.equal(refused.headers.get('access-control-allow-credentials'), 'true');
  for (const origin of ['https://evil.example', 'http://localhost:5173.evil.example', 'null']) {
    for (const method of ['OPTIONS', 'GET']) {
      assert.equal((await ask(origin, method)).headers.get('access-control-allow-origin'), null, origin);
    }
  }
});

test('production refuses an unencrypted database', () => {
  const run = (query) =>
    spawnSync(process.execPath, ['-e', "import('./src/utils/env.js')"], {
      env: { ...process.env, NODE_ENV: 'production', GEMINI_API_KEY: 'x', DATABASE_URL: `postgres://u:hidden@db.example.com/x${query}` },
      encoding: 'utf8',
    });
  for (const query of ['', '?sslmode=require']) {
    const { status, stderr } = run(query);
    assert.equal(status, 1);
    assert.match(stderr, /DATABASE_URL.*verify-full/);
    assert.doesNotMatch(stderr, /hidden/);
  }
  assert.equal(run('?sslmode=verify-full&sslrootcert=x').status, 0);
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
