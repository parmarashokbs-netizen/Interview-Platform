import { api, login, PASSWORD, pool, start, stop, student } from './helpers.js';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

before(start);
after(stop);

const me = (s) => api('GET', '/me', { access: s.access });

test('each student sees and changes only their own account', async () => {
  const [a, b] = [await student(), await student()];
  await pool.query('INSERT INTO usage_daily (user_id, resumes, interviews) VALUES ($1, 1, 5)', [a.id]);
  const patched = await api('PATCH', '/me', { access: a.access, body: { targetRole: ' Backend developer ' } });
  assert.deepEqual(patched.body, {
    id: a.id,
    email: a.email,
    role: 'candidate',
    targetRole: 'Backend developer',
    remainingToday: { resumes: 2, interviews: 0 },
    uploadsEnabled: true,
    deletionDate: null,
  });
  assert.deepEqual((await me(b)).body, {
    id: b.id,
    email: b.email,
    role: 'candidate',
    targetRole: null,
    remainingToday: { resumes: 3, interviews: 2 },
    uploadsEnabled: true,
    deletionDate: null,
  });
});

test('only targetRole can be changed', async () => {
  const s = await student();
  for (const body of [{ role: 'admin' }, { targetRole: 'x', email: 'e@example.com' }, { targetRole: 'a\0b' }, {}]) {
    assert.equal((await api('PATCH', '/me', { access: s.access, body })).code, 'VALIDATION_ERROR');
  }
});

test('deletion needs the password, waits 7 days and can be cancelled', async () => {
  const s = await student();
  const bystander = await student();
  const { rows } = await pool.query(
    `INSERT INTO interview_sessions (user_id, status, role, difficulty, config)
     VALUES ($1, 'in_progress', 'r', 'easy', '{}'), ($2, 'in_progress', 'r', 'easy', '{}') RETURNING id`,
    [s.id, bystander.id],
  );
  const remove = (password) => api('DELETE', '/me', { access: s.access, body: { password } });

  assert.equal((await remove('wrong password')).code, 'INVALID_CREDENTIALS');
  assert.equal((await me(s)).body.deletionDate, null);

  const res = await remove(PASSWORD);
  assert.equal(res.status, 202);
  const days = (new Date(res.body.deletionDate) - Date.now()) / 86_400_000;
  assert.ok(days > 6.99 && days <= 7.01, `${days} days`);
  assert.equal((await remove(PASSWORD)).body.deletionDate, res.body.deletionDate);

  assert.equal((await api('POST', '/auth/refresh', { cookie: s.cookie })).code, 'UNAUTHENTICATED');
  assert.equal((await api('POST', '/auth/refresh', { cookie: bystander.cookie })).status, 200);
  const sessions = await pool.query('SELECT status FROM interview_sessions WHERE id = ANY($1) ORDER BY status', [
    rows.map((r) => r.id),
  ]);
  assert.deepEqual(sessions.rows.map((r) => r.status), ['discarded', 'in_progress']);

  const again = await login(s.email);
  assert.equal(again.body.user.deletionDate, res.body.deletionDate);
  assert.equal((await api('POST', '/me/deletion/cancel', { access: again.body.accessToken })).status, 204);
  assert.equal((await me(s)).body.deletionDate, null);
});

test('an access token stops working once the account is gone', async () => {
  const s = await student();
  await pool.query('DELETE FROM users WHERE id = $1', [s.id]);
  assert.equal((await me(s)).code, 'UNAUTHENTICATED');
});
