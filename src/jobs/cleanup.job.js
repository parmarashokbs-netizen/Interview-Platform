import { transaction } from '../db/postgres.js';
import { clearOldRawOutput } from '../models/aiCall.model.js';
import { deleteOldUnfinished, listOverdueSessions, lockSessionForJob } from '../models/interview.model.js';
import { listOldFiles } from '../models/resume.model.js';
import { deleteExpiredTokens } from '../models/token.model.js';
import { listUsersToDelete } from '../models/user.model.js';
import { deleteForever } from '../services/account.service.js';
import { deleteOldFile } from '../services/resume.service.js';
import { applyTimeLimits } from '../services/turn.service.js';
import { log } from '../utils/log.js';

/** Runs `work` for every ID. One failure does not stop the others. */
async function each(what, ids, work, failures) {
  let done = 0;
  for (const id of ids) {
    try {
      await work(id);
      done++;
    } catch (err) {
      failures.push(err);
      log('error', 'cleanup_failed', { what, id, error: err.message });
    }
  }
  return done;
}

/** Makes pg-boss try again. What did succeed stays done. */
function throwIfAny(failures) {
  if (failures.length) throw new Error(`${failures.length} clean-up steps failed`, { cause: failures[0] });
}

/** Every 5 minutes: pauses, ends or refunds interviews whose student has not come back. */
export async function sweepJob() {
  const failures = [];
  const limitOne = (id) =>
    transaction(async (db) => {
      const session = await lockSessionForJob(db, id);
      if (session) await applyTimeLimits(db, session);
    });
  const interviews = await each('interview', await listOverdueSessions(), limitOne, failures);
  if (interviews) log('info', 'swept', { interviews });
  throwIfAny(failures);
}

/** Every hour: deletes everything that has been kept for as long as we promised. */
export async function purgeJob() {
  const failures = [];
  const counts = {
    accounts: await each('account', await listUsersToDelete(), deleteForever, failures),
    files: await each('file', await listOldFiles(), deleteOldFile, failures),
    interviews: await deleteOldUnfinished(),
    aiReplies: await clearOldRawOutput(),
    tokens: await deleteExpiredTokens(),
  };
  if (Object.values(counts).some(Boolean)) log('info', 'purged', counts);
  throwIfAny(failures);
}
