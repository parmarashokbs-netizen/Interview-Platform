import { api, login, newEmail, PASSWORD, randomIp, start, stop, student } from './helpers.js';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { redis } from '../src/db/redis.js';

before(async () => {
  await start();
  await redis.connect();
  await redis.flushDb();
});
after(stop);

const count = (replies, status) => replies.filter((r) => r.status === status).length;

async function wrongLogins(email, ip) {
  const replies = await Promise.all(Array.from({ length: 10 }, () => login(email, 'wrong password', ip?.())));
  assert.deepEqual([count(replies, 401), count(replies, 429)], [5, 5]);
}

// Runs once with Redis and once without it.
async function checkLimits() {
  const s = await student();

  // By email, from ten different IPs at the same moment.
  await wrongLogins(s.email);
  const blocked = await login(s.email);
  assert.equal(blocked.code, 'RATE_LIMITED');
  const wait = Number(blocked.headers.get('retry-after'));
  assert.ok(wait > 0 && wait <= 900, `Retry-After ${wait}`);

  // Correct logins are never counted.
  const other = await student();
  const ip = randomIp();
  for (let i = 0; i < 8; i++) assert.equal((await login(other.email, PASSWORD, ip)).status, 200);

  // By IP, with a different email each time.
  const attackerIp = randomIp();
  const guesses = [];
  for (let i = 0; i < 6; i++) guesses.push((await login(newEmail(), PASSWORD, attackerIp)).status);
  assert.deepEqual(guesses, [401, 401, 401, 401, 401, 429]);

  const signUps = [];
  for (let i = 0; i < 6; i++) {
    signUps.push((await api('POST', '/auth/register', { body: { email: newEmail(), password: PASSWORD }, ip })).status);
  }
  assert.deepEqual(signUps, [201, 201, 201, 201, 201, 429]);

  for (const path of ['/auth/forgot-password', '/auth/resend-verification']) {
    const ask = () => api('POST', path, { body: { email: other.email } });
    assert.equal((await ask()).status, 202);
    assert.equal((await ask()).status, 429);
  }

  const remove = () => api('DELETE', '/me', { access: other.access, body: { password: 'wrong password' } });
  const removals = [];
  for (let i = 0; i < 6; i++) removals.push((await remove()).status);
  assert.deepEqual(removals, [401, 401, 401, 401, 401, 429]);
}

test('limits are counted in Redis, without email addresses', async () => {
  await checkLimits();
  const keys = await redis.keys('*');
  assert.ok(keys.length > 10);
  assert.ok(!keys.some((k) => k.includes('@')));
  for (const key of keys) assert.ok((await redis.ttl(key)) > 0, `${key} expires`);
});

test('limits and login still work when Redis is down', async () => {
  redis.destroy();
  await checkLimits();
});
