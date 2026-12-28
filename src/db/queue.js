import { PgBoss } from 'pg-boss';
import { context } from '../utils/context.js';
import { log } from '../utils/log.js';
import { pool } from './postgres.js';

export const boss = new PgBoss({ db: { executeSql: (text, values) => pool.query(text, values) } });

boss.on('error', (err) => log('error', 'queue', { error: err.message }));

const QUEUES = {
  // Retries for about a day, to outlast Brevo's daily limit.
  'email.send': { retryLimit: 30, retryDelay: 30, retryBackoff: true, retryDelayMax: 3600, expireInSeconds: 60 },
  // Outlasts a short ClamAV or storage outage, then hands the job to resume.failed.
  'resume.failed': { retryLimit: 10, retryDelay: 30, retryBackoff: true, retryDelayMax: 3600 },
  // After 10 minutes the interview is failed and refunded instead (see interview.service.js).
  'interview.prepare': { retryLimit: 5, retryDelay: 5, retryBackoff: true, expireInSeconds: 120 },
  'turn.failed': { retryLimit: 20, retryDelay: 5, retryBackoff: true, retryDelayMax: 300 },
  // A student is waiting, so give up quickly and let turn.failed move the interview on.
  'turn.message': { retryLimit: 2, retryDelay: 1, expireInSeconds: 120, deadLetter: 'turn.failed' },
  'interview.report': { retryLimit: 20, retryDelay: 5, retryBackoff: true, retryDelayMax: 3600, expireInSeconds: 120 },
  // Both run again soon anyway, and carry on where the last run stopped.
  sweep: { retryLimit: 1, expireInSeconds: 240 },
  purge: { retryLimit: 3, retryDelay: 60, retryBackoff: true, expireInSeconds: 900 },
  'resume.process': {
    retryLimit: 8,
    retryDelay: 15,
    retryBackoff: true,
    retryDelayMax: 300,
    expireInSeconds: 300,
    deadLetter: 'resume.failed',
  },
};

export async function startQueue() {
  await boss.start();
  for (const [name, options] of Object.entries(QUEUES)) await boss.createQueue(name, options);
}

/**
 * Adds a job. Pass a transaction's client as `db` to save the job with its data or not at all.
 * Put IDs in `data`, never private data: it stays readable in the queue table.
 */
export function addJob(db, name, data) {
  return boss.send(
    name,
    { ...data, requestId: context.getStore()?.requestId },
    { db: { executeSql: (text, values) => db.query(text, values) } },
  );
}
