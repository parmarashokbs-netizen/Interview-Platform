import './setup.js';
import { randomInt } from 'node:crypto';

const { app } = await import('../src/app.js');
const { migrate } = await import('../src/db/migrate.js');
const { pool } = await import('../src/db/postgres.js');
const { boss, startQueue } = await import('../src/db/queue.js');
const { emailJob } = await import('../src/jobs/email.job.js');

export { boss, pool };
export const PASSWORD = 'correct horse battery';

// Stands in for Brevo. Every other request goes through as normal.
export const brevo = { sent: [], status: 201 };
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (!String(url).startsWith('https://api.brevo.com/')) return realFetch(url, options);
  if (brevo.status !== 201) return Response.json({ code: 'too_many_requests' }, { status: brevo.status });
  const body = JSON.parse(options.body);
  brevo.sent.push({ to: body.to[0].email, subject: body.subject, text: body.textContent });
  return Response.json({}, { status: 201 });
};

let server, base;
export async function start() {
  await migrate();
  await startQueue();
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
}
export async function stop() {
  server.close();
  await boss.stop({ graceful: false });
  await pool.end();
}

export const randomIp = () => `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`;

/** Sends a request, from a new IP unless one is given. */
export async function api(method, path, { body, form, access, cookie, ip = randomIp() } = {}) {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: {
      'X-Forwarded-For': ip,
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(access && { Authorization: `Bearer ${access}` }),
      ...(cookie && { Cookie: `refresh_token=${cookie}` }),
    },
    body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const text = await res.text();
  const setCookie = res.headers.get('set-cookie');
  return {
    status: res.status,
    headers: res.headers,
    body: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text,
    code: res.status >= 400 ? JSON.parse(text).error.code : undefined,
    setCookie,
    cookie: setCookie?.match(/^refresh_token=([^;]*)/)[1] || undefined,
  };
}

/** Runs every waiting email job and returns the emails it sent. */
export async function runEmails() {
  brevo.sent = [];
  for (let job; ([job] = await boss.fetch('email.send')), job; ) {
    await emailJob(job.data);
    await boss.complete('email.send', job.id);
  }
  return brevo.sent;
}

export const tokenIn = (email) => email.text.match(/#token=(\S+)/)[1];

let n = 0;
export const newEmail = () => `student${++n}@example.com`;

export async function registered(email = newEmail()) {
  await api('POST', '/auth/register', { body: { email, password: PASSWORD } });
  const token = tokenIn((await runEmails()).find((e) => e.to === email));
  return { email, token };
}

export const login = (email, password = PASSWORD, ip) =>
  api('POST', '/auth/login', { body: { email, password }, ip });

/** A verified, logged-in student. */
export async function student() {
  const { email, token } = await registered();
  await api('POST', '/auth/verify-email', { body: { token } });
  const res = await login(email);
  return { email, id: res.body.user.id, access: res.body.accessToken, cookie: res.cookie };
}
