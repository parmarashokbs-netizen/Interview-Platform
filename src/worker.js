import { pool } from './db/postgres.js';
import { addJob, boss } from './db/queue.js';
import { purgeJob, sweepJob } from './jobs/cleanup.job.js';
import { emailJob } from './jobs/email.job.js';
import { prepareJob, reportJob } from './jobs/interview.job.js';
import { failResumeJob, resumeJob } from './jobs/resume.job.js';
import { failTurnJob, turnJob } from './jobs/turn.job.js';
import { env } from './utils/env.js';
import { log } from './utils/log.js';

/** Runs `handler(data)` for each job. If it throws, pg-boss retries the job later. */
async function work(name, handler, options) {
  await boss.work(name, options, async ([job]) => {
    const fields = { job: name, jobId: job.id, requestId: job.data.requestId };
    const start = performance.now();
    try {
      await handler(job.data);
    } catch (err) {
      log('error', 'job_failed', { ...fields, error: err.stack });
      throw err;
    }
    log('info', 'job_done', { ...fields, ms: Math.round(performance.now() - start) });
  });
}

export async function startWorker() {
  await work('email.send', emailJob, { pollingIntervalSeconds: 2 });
  await work('interview.prepare', prepareJob, { pollingIntervalSeconds: 1 });
  // Several at once, so one student does not wait for another student's AI reply.
  await work('turn.message', turnJob, { pollingIntervalSeconds: 0.5, localConcurrency: 5 });
  await work('turn.failed', failTurnJob, { pollingIntervalSeconds: 2 });
  await work('interview.report', reportJob, { pollingIntervalSeconds: 2 });
  await work('sweep', sweepJob, { pollingIntervalSeconds: 10 });
  await work('purge', purgeJob, { pollingIntervalSeconds: 10 });
  await boss.schedule('sweep', '*/5 * * * *', {});
  await boss.schedule('purge', '17 * * * *', {});
  // A free host sleeps when nobody visits and misses those times, so catch up at every start.
  await addJob(pool, 'sweep', {});
  await addJob(pool, 'purge', {});
  if (env.UPLOADS_ENABLED) {
    await work('resume.process', resumeJob, { pollingIntervalSeconds: 2 });
    await work('resume.failed', failResumeJob, { pollingIntervalSeconds: 10 });
  }
}
