import {
  api, boss, brevo, login, newEmail, PASSWORD, pool, registered, runEmails, start, stop, student, tokenIn,
} from './helpers.js';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';
import { emailJob } from '../src/jobs/email.job.js';

before(start);
after(stop);

const refresh = (cookie) => api('POST', '/auth/refresh', { cookie });
const assertFails = (res, status, code) => assert.deepEqual([res.status, res.code], [status, code]);
const ageRotation = (userId) =>
  pool.query(`UPDATE refresh_tokens SET rotated_at = rotated_at - interval '11 seconds' WHERE user_id = $1`, [userId]);
const liveTokens = async (userId) =>
  (
    await pool.query(
      'SELECT count(*)::int n FROM refresh_tokens WHERE user_id = $1 AND revoked_at IS NULL AND rotated_at IS NULL',
      [userId],
    )
  ).rows[0].n;

test('sign up, verify, log in', async () => {
  const email = 'First.Student@Example.com';
  const reg = await api('POST', '/auth/register', { body: { email, password: PASSWORD } });
  assert.equal(reg.status, 201);

  assertFails(await login(email), 403, 'EMAIL_NOT_VERIFIED');
  assertFails(await login(email, 'wrong password'), 401, 'INVALID_CREDENTIALS');

  const [mail] = await runEmails();
  assert.equal(mail.to, 'first.student@example.com');
  const token = tokenIn(mail);
  assertFails(
    await api('POST', '/auth/reset-password', { body: { token, newPassword: PASSWORD } }),
    400,
    'INVALID_OR_EXPIRED_TOKEN',
  );
  assert.equal((await api('POST', '/auth/verify-email', { body: { token } })).status, 204);
  assertFails(await api('POST', '/auth/verify-email', { body: { token } }), 400, 'INVALID_OR_EXPIRED_TOKEN');

  const res = await login(email);
  assert.equal(res.status, 200);
  assert.equal(res.body.expiresIn, 900);
  assert.deepEqual(Object.keys(res.body.user), ['id', 'email', 'targetRole', 'deletionDate']);
  for (const part of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/api/auth']) {
    assert.ok(res.setCookie.includes(part), part);
  }
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('a taken email gets the same reply and a different email', async () => {
  const { email } = await registered();
  const again = await api('POST', '/auth/register', { body: { email, password: 'another password' } });
  assert.deepEqual([again.status, again.body], [201, { message: 'Check your email.' }]);
  assert.match((await runEmails())[0].subject, /already have an account/);
  assertFails(await login(email, 'another password'), 401, 'INVALID_CREDENTIALS');
});

test('two sign-ups at once make one account', async () => {
  const body = { email: newEmail(), password: PASSWORD };
  const replies = await Promise.all([1, 2, 3].map(() => api('POST', '/auth/register', { body })));
  assert.deepEqual(replies.map((r) => r.status), [201, 201, 201]);
  const { rows } = await pool.query('SELECT count(*)::int n FROM users WHERE email = $1', [body.email]);
  assert.equal(rows[0].n, 1);
  await runEmails();
});

test('bad input is refused', async () => {
  const email = newEmail();
  const bad = [
    { email, password: PASSWORD, role: 'admin' },
    { email, password: 'too short' },
    { email, password: 'é'.repeat(37) }, // 74 bytes
    { email: 'nope', password: PASSWORD },
    { email: { $ne: null }, password: PASSWORD },
    undefined,
  ];
  for (const body of bad) assertFails(await api('POST', '/auth/register', { body }), 400, 'VALIDATION_ERROR');
});

test('an unknown email gets the same replies as a known one', async () => {
  const known = await student();
  for (const path of ['/auth/forgot-password', '/auth/resend-verification']) {
    const a = await api('POST', path, { body: { email: known.email } });
    const b = await api('POST', path, { body: { email: newEmail() } });
    assert.equal(a.status, 202);
    assert.deepEqual([b.status, b.body], [a.status, a.body]);
  }
  // Only the reset: a verified student needs no verification email.
  assert.deepEqual((await runEmails()).map((e) => e.subject), ['Reset your password']);
});

test('refresh swaps the token', async () => {
  const s = await student();
  const res = await refresh(s.cookie);
  assert.equal(res.status, 200);
  assert.ok(res.cookie && res.cookie !== s.cookie);
  assert.equal((await api('GET', '/me', { access: res.body.accessToken })).body.id, s.id);
  assert.equal((await refresh(res.cookie)).status, 200);
});

test('two tabs refreshing together both stay logged in', async () => {
  const s = await student();
  const replies = await Promise.all([refresh(s.cookie), refresh(s.cookie)]);
  assert.deepEqual(replies.map((r) => r.status), [200, 200]);
  const cookies = replies.map((r) => r.cookie).filter(Boolean);
  assert.equal(cookies.length, 1);
  assert.equal((await refresh(cookies[0])).status, 200);
});

test('a stolen token used later ends the whole login, but not other logins', async () => {
  const s = await student();
  const otherDevice = await login(s.email);
  const next = await refresh(s.cookie);
  await ageRotation(s.id);
  assertFails(await refresh(s.cookie), 401, 'TOKEN_REUSE');
  assertFails(await refresh(next.cookie), 401, 'UNAUTHENTICATED');
  assertFails(await refresh(s.cookie), 401, 'UNAUTHENTICATED');
  assert.equal((await refresh(otherDevice.cookie)).status, 200);
});

test('a login lasts 30 days at most', async () => {
  const s = await student();
  await pool.query(`UPDATE refresh_tokens SET created_at = now() - interval '29 days' WHERE user_id = $1`, [s.id]);
  const res = await refresh(s.cookie);
  const { rows } = await pool.query(
    'SELECT extract(epoch FROM max(expires_at) - now())::int AS left FROM refresh_tokens WHERE user_id = $1 AND rotated_at IS NULL',
    [s.id],
  );
  assert.ok(rows[0].left > 86_000 && rows[0].left <= 86_400, `${rows[0].left}s left`);
  await pool.query(`UPDATE refresh_tokens SET expires_at = now() WHERE user_id = $1`, [s.id]);
  assertFails(await refresh(res.cookie), 401, 'UNAUTHENTICATED');
});

test('missing, unknown and odd refresh cookies are refused', async () => {
  for (const cookie of [undefined, 'unknown', 'j%3A%7B%22a%22%3A1%7D']) {
    assertFails(await refresh(cookie), 401, 'UNAUTHENTICATED');
    assert.equal((await api('POST', '/auth/logout', { cookie })).status, 204);
  }
});

test('logout ends one login, logout-all ends every login', async () => {
  const s = await student();
  const [b, c] = [await login(s.email), await login(s.email)];
  const out = await api('POST', '/auth/logout', { cookie: s.cookie });
  assert.equal(out.status, 204);
  assert.match(out.setCookie, /refresh_token=;.*Path=\/api\/auth/);
  assertFails(await refresh(s.cookie), 401, 'UNAUTHENTICATED');
  assert.equal((await refresh(b.cookie)).status, 200);
  assert.equal((await api('POST', '/auth/logout-all', { access: s.access })).status, 204);
  assertFails(await refresh(c.cookie), 401, 'UNAUTHENTICATED');
  assertFails(await api('POST', '/auth/logout-all'), 401, 'UNAUTHENTICATED');
});

test('logout-all leaves nothing behind when it races a refresh', async () => {
  const s = await student();
  for (let i = 0; i < 15; i++) {
    const { cookie } = await login(s.email);
    await Promise.all([refresh(cookie), api('POST', '/auth/logout-all', { access: s.access })]);
    assert.equal(await liveTokens(s.id), 0);
  }
});

test('reset changes the password, verifies the email and ends every login', async () => {
  const { email } = await registered(); // never verified
  const forgot = () => api('POST', '/auth/forgot-password', { body: { email } });
  await forgot();
  const [mail] = await runEmails();
  await pool.query(`INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at)
    SELECT id, 'reset_password', sha256('older-link'), now() + interval '1 hour' FROM users WHERE email = $1`, [email]);
  const body = { token: tokenIn(mail), newPassword: 'a brand new password' };

  const replies = await Promise.all([1, 2].map(() => api('POST', '/auth/reset-password', { body })));
  assert.deepEqual(replies.map((r) => r.status).sort(), [204, 400]);
  assertFails(
    await api('POST', '/auth/reset-password', { body: { ...body, token: 'older-link' } }),
    400,
    'INVALID_OR_EXPIRED_TOKEN',
  );
  assert.deepEqual((await runEmails()).map((e) => e.subject), ['Your password was changed']);
  assertFails(await login(email), 401, 'INVALID_CREDENTIALS');
  assert.equal((await login(email, body.newPassword)).status, 200);
});

test('reset ends logins that were already open', async () => {
  const s = await student();
  await api('POST', '/auth/forgot-password', { body: { email: s.email } });
  const token = tokenIn((await runEmails())[0]);
  await api('POST', '/auth/reset-password', { body: { token, newPassword: 'a brand new password' } });
  assertFails(await refresh(s.cookie), 401, 'UNAUTHENTICATED');
});

test('an expired link is refused', async () => {
  const { token } = await registered();
  await pool.query('UPDATE auth_tokens SET expires_at = now() WHERE token_hash = sha256($1)', [Buffer.from(token)]);
  assertFails(await api('POST', '/auth/verify-email', { body: { token } }), 400, 'INVALID_OR_EXPIRED_TOKEN');
});

test('forged and expired access tokens are refused', async () => {
  const s = await student();
  const secret = process.env.JWT_SECRET;
  const bad = [
    jwt.sign({ sub: s.id }, 'y'.repeat(43)),
    jwt.sign({ sub: s.id }, '', { algorithm: 'none' }),
    jwt.sign({ sub: s.id }, secret, { algorithm: 'HS512' }),
    jwt.sign({ sub: s.id }, secret, { expiresIn: -1 }),
    'nonsense',
    undefined,
  ];
  for (const access of bad) assertFails(await api('GET', '/me', { access }), 401, 'UNAUTHENTICATED');
});

test('jobs hold IDs only, and a failed email is retried', async () => {
  const email = newEmail();
  const res = await api('POST', '/auth/register', { body: { email, password: PASSWORD } });
  const [job] = await boss.fetch('email.send');
  assert.deepEqual(Object.keys(job.data).sort(), ['requestId', 'type', 'userId']);
  assert.equal(job.data.requestId, res.headers.get('x-request-id'));

  brevo.status = 429;
  await assert.rejects(emailJob(job.data), (err) => /429/.test(err.message) && !err.message.includes(email));
  brevo.status = 201;
  await boss.fail('email.send', job.id);
  const { rows } = await pool.query('SELECT state, retry_limit FROM pgboss.job WHERE id = $1', [job.id]);
  assert.deepEqual(rows[0], { state: 'retry', retry_limit: 30 });

  brevo.sent = [];
  await emailJob(job.data);
  const verified = await api('POST', '/auth/verify-email', { body: { token: tokenIn(brevo.sent[0]) } });
  assert.equal(verified.status, 204);
});
