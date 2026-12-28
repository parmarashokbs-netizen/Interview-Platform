import { api, boss, pool, student } from './helpers.js';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { resumeJob } from '../src/jobs/resume.job.js';
import { env } from '../src/utils/env.js';

/** Stands in for the storage bucket. Set `down` to make it fail. */
export const storage = { files: new Map(), down: false };
const nextFetch = globalThis.fetch;
globalThis.fetch = async (request, options) => {
  if (!(request instanceof Request) || !request.url.startsWith('http://storage.test/s3/private/')) {
    return nextFetch(request, options);
  }
  if (!request.headers.get('authorization')?.startsWith('AWS4-HMAC-SHA256 ')) return new Response('', { status: 403 });
  if (storage.down) return new Response('', { status: 503 });
  const key = new URL(request.url).pathname.replace('/s3/private/', '');
  if (request.method === 'PUT') storage.files.set(key, Buffer.from(await request.arrayBuffer()));
  if (request.method === 'DELETE') return new Response(null, { status: storage.files.delete(key) ? 204 : 404 });
  if (!storage.files.has(key)) return new Response('', { status: 404 });
  return new Response(request.method === 'GET' ? storage.files.get(key) : '');
};

/** Stands in for clamd. It speaks the real INSTREAM protocol; `reply` overrides its answer. */
export const scanner = { reply: undefined };
const clamd = createServer((socket) => {
  let data = Buffer.alloc(0);
  socket.on('error', () => {});
  socket.on('data', (chunk) => {
    data = Buffer.concat([data, chunk]);
    if (data.length < 14) return;
    if (data.subarray(0, 10).toString() !== 'zINSTREAM\0') return socket.end('UNKNOWN COMMAND\0');
    const size = data.readUInt32BE(10);
    if (data.length < 14 + size + 4) return;
    if (data.readUInt32BE(14 + size) !== 0) return socket.end('stream: not ended ERROR\0');
    const infected = data.subarray(14, 14 + size).includes('FAKE-VIRUS');
    socket.end(scanner.reply ?? (infected ? 'stream: Test.Virus FOUND\0' : 'stream: OK\0'));
  });
});
clamd.listen(0, '127.0.0.1');
await once(clamd, 'listening');
clamd.unref();
env.CLAMAV_PORT = clamd.address().port;

/** A small PDF with one line of text per item, on as many pages as asked. */
export function makePdf(lines = [], { pages = 1, trailer = '' } = {}) {
  const content = `BT /F 10 Tf 40 780 Td 12 TL ${lines.map((l) => `(${l.replace(/[()\\]/g, '\\$&')}) Tj T*`).join(' ')} ET`;
  const ids = Array.from({ length: pages }, (_, i) => 5 + i);
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    `<</Type/Pages/Count ${pages}/Kids[${ids.map((id) => `${id} 0 R`).join(' ')}]>>`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
    `<</Length ${content.length}>>stream\n${content}\nendstream`,
    ...ids.map(() => '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F 3 0 R>>>>>>'),
  ];
  const body = objects.map((o, i) => `${i + 1} 0 obj${o}endobj\n`).join('');
  return Buffer.from(`%PDF-1.4\n${body}trailer<</Root 1 0 R${trailer}>>\n%%EOF`);
}

export const GOOD_PDF = makePdf(Array(12).fill('Built a REST API with Node.js and PostgreSQL for a busy college shop.'));

export function upload(s, file = GOOD_PDF, targetRole) {
  const form = new FormData();
  if (targetRole !== undefined) form.set('targetRole', targetRole);
  if (file) form.set('file', new Blob([file]), 'my secret name.pdf');
  return api('POST', '/resumes', { access: s.access, form });
}

/** Runs every waiting resume job. */
export async function runResumes() {
  for (let job; ([job] = await boss.fetch('resume.process')), job; ) {
    await resumeJob(job.data);
    await boss.complete('resume.process', job.id);
  }
}

export const getResume = (s, id) => api('GET', `/resumes/${id}`, { access: s.access });

/** Uploads a file as a new student, processes it, and returns the finished resume. */
export async function processed(file, targetRole) {
  const s = await student();
  const { body } = await upload(s, file, targetRole);
  await runResumes();
  return { s, id: body.id, resume: (await getResume(s, body.id)).body };
}

export const uploadsUsed = async (s) =>
  (await pool.query('SELECT coalesce(sum(resumes), 0)::int n FROM usage_daily WHERE user_id = $1', [s.id])).rows[0].n;
