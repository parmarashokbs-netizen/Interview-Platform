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
