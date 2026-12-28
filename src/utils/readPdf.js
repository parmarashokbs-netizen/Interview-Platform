import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { RESUME_MAX_CHARS, RESUME_MAX_PAGES, RESUME_MIN_CHARS } from '../constants.js';

const CHILD = fileURLToPath(new URL('../jobs/readPdf.child.js', import.meta.url));
const LIBRARY = fileURLToPath(new URL('../../node_modules/unpdf/', import.meta.url));
const PACKAGE = fileURLToPath(new URL('../../package.json', import.meta.url));
const TIME_LIMIT_MS = 20_000;
const MEMORY_LIMIT_MB = 300;
const MAX_OUTPUT_BYTES = 5 * 1024 * 1024;

/** Memory in use by another process, or 0 where the system does not say (only Linux does). */
async function memoryMb(pid) {
  const status = await readFile(`/proc/${pid}/status`, 'utf8').catch(() => '');
  return Number(status.match(/^VmRSS:\s+(\d+)/m)?.[1] ?? 0) / 1024;
}

/**
 * Returns the PDF's { text, links }, or null if it has no usable text: a scan, or a file that is
 * protected, broken, or built to use up time or memory.
 */
export async function readPdf(file) {
  const child = spawn(
    process.execPath,
    [
      `--max-old-space-size=${MEMORY_LIMIT_MB}`,
      // No network, no other programs, and no files except its own code.
      '--permission',
      ...[CHILD, LIBRARY, PACKAGE].map((path) => `--allow-fs-read=${path}`),
      CHILD,
      String(RESUME_MAX_PAGES),
    ],
    // It must not see our secrets. Windows cannot start a program without SystemRoot.
    { env: { SystemRoot: process.env.SystemRoot }, stdio: ['pipe', 'pipe', 'ignore'] },
  );
  const kill = () => child.kill('SIGKILL');
  const timer = setTimeout(kill, TIME_LIMIT_MS);
  // The heap limit above does not cover unpacked PDF data, so watch the whole process too.
  const watcher = setInterval(async () => {
    if ((await memoryMb(child.pid)) > MEMORY_LIMIT_MB) kill();
  }, 100);

  try {
    const output = await new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      child.stdout.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_OUTPUT_BYTES) kill();
        else chunks.push(chunk);
      });
      child.on('error', reject); // could not start: our fault, so the job retries
      child.on('close', (code) => resolve(code === 0 ? Buffer.concat(chunks).toString() : null));
      child.stdin.on('error', () => {}); // it may exit before reading everything
      child.stdin.end(file);
    });
    if (!output) return null;
    const { text, links } = JSON.parse(output);
    // Postgres cannot store NUL, and other control characters are only noise.
    const clean = text.replace(/[^\P{Cc}\n]/gu, ' ').slice(0, RESUME_MAX_CHARS).toWellFormed();
    const letters = clean.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
    return letters < RESUME_MIN_CHARS ? null : { text: clean, links };
  } finally {
    clearTimeout(timer);
    clearInterval(watcher);
  }
}
