import './setup.js';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ROLE_NAMES as OFFERED_ROLES } from '../public/roles.js';

const { app } = await import('../src/app.js');
const { pool } = await import('../src/db/postgres.js');
const { ROLE_NAMES } = await import('../src/utils/roles.js');

let server, base;
before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.close();
  await pool.end();
});

const visit = (path) => fetch(base + path, { headers: { Accept: 'text/html,*/*' } });

test('every page address opens the website, and only our own scripts may run', async () => {
  for (const path of ['/', '/verify-email', '/reset-password', '/forgot-password', '/interviews/123']) {
    const res = await visit(path);
    assert.equal(res.status, 200, path);
    assert.match(await res.text(), /<script type="module" src="\/app\.js">/);
    assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
  }
});

test('API paths and missing files stay errors', async () => {
  for (const path of ['/api/nope', '/API/nope']) assert.equal((await visit(path)).status, 404, path);
  assert.equal((await visit('/api/me')).status, 401);
  assert.equal((await fetch(`${base}/pages/missing.js`)).status, 404);
  // Only the public folder is served.
  for (const path of ['/../.env', '/%2e%2e/.env', '/.env', '/package.json']) assert.equal((await fetch(base + path)).status, 404, path);
});

test('the roles offered on the pages are the ones that have questions', () => {
  assert.deepEqual(OFFERED_ROLES, ROLE_NAMES);
});
