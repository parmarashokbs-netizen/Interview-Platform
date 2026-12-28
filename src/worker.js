import { boss } from './db/queue.js';
import { emailJob } from './jobs/email.job.js';
import { failResumeJob, resumeJob } from './jobs/resume.job.js';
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
  if (env.UPLOADS_ENABLED) {
    await work('resume.process', resumeJob, { pollingIntervalSeconds: 2 });
    await work('resume.failed', failResumeJob, { pollingIntervalSeconds: 10 });
  }
}
