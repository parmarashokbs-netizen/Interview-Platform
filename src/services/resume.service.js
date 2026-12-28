import { randomUUID } from 'node:crypto';
import { DAILY_LIMITS } from '../constants.js';
import { transaction } from '../db/postgres.js';
import { addJob } from '../db/queue.js';
import * as resumes from '../models/resume.model.js';
import { getUsageToday, refundDailySlot, takeDailySlot } from '../models/usage.model.js';
import { findUserById, lockUser } from '../models/user.model.js';
import { AppError } from '../utils/AppError.js';
import { quotaExceeded } from '../utils/dailyLimit.js';
import { env } from '../utils/env.js';
import { log } from '../utils/log.js';
import { toPage } from '../utils/pagination.js';
import { deleteFile, downloadUrl, putPdf } from '../utils/storage.js';

const PRACTICE_NOTE = "This is a practice score. Every employer's system works differently.";

// Files wait in quarantine/ until the virus scan has passed. Only resumes/ can be downloaded.
export const quarantineKey = (id) => `quarantine/${id}.pdf`;
export const cleanKey = (id) => `resumes/${id}.pdf`;

const notFound = () => new AppError('NOT_FOUND', 'Not found.');
const noUploadsLeft = () => quotaExceeded('You have used all of today’s resume uploads.');

function assertMayUpload(user) {
  if (!user) throw new AppError('UNAUTHENTICATED', 'Please log in.');
  if (user.deletion_date) {
    throw new AppError('ACCOUNT_PENDING_DELETION', 'Cancel your account deletion before uploading a resume.');
  }
}

/** Checked before the file is read, so a refused upload costs us nothing. */
export async function checkUploadAllowed(userId) {
  if (!env.UPLOADS_ENABLED) {
    throw new AppError('SERVICE_UNAVAILABLE', 'Resume uploads are turned off on this server.');
  }
  const [user, usage] = await Promise.all([findUserById(userId), getUsageToday(userId)]);
  assertMayUpload(user);
  if (usage.resumes >= DAILY_LIMITS.resumes) throw noUploadsLeft();
  if (usage.ai_calls >= DAILY_LIMITS.ai_calls) throw quotaExceeded('You have reached today’s AI limit.');
}

export async function upload(userId, file, targetRole) {
  if (!file.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
    throw new AppError('UNSUPPORTED_MEDIA_TYPE', 'Please upload a PDF file.');
  }
  const id = randomUUID();
  const storageKey = quarantineKey(id);
  try {
    await putPdf(storageKey, file);
  } catch (cause) {
    throw new AppError('SERVICE_UNAVAILABLE', 'The file could not be saved. Please try again.', { cause });
  }
  try {
    return await transaction(async (db) => {
      assertMayUpload(await lockUser(db, userId));
      if (!(await takeDailySlot(db, userId, 'resumes'))) throw noUploadsLeft();
      const resume = await resumes.insertResume(db, { id, userId, targetRole, storageKey });
      await addJob(db, 'resume.process', { resumeId: id });
      return resume;
    });
  } catch (err) {
    // If this fails too, the bucket's own 31-day rule removes the file.
    await deleteFile(storageKey).catch((e) => log('error', 'orphan_file', { key: storageKey, error: e.message }));
    throw err;
  }
}

const summary = (r) => ({
  id: r.id,
  status: r.status,
  targetRole: r.target_role,
  scoredRole: r.scored_role,
  score: r.ats_score,
  createdAt: r.created_at,
});

export const list = async (userId, { limit, cursor }) =>
  toPage(await resumes.listResumes(userId, limit + 1, cursor), limit, summary);

export async function get(userId, id) {
  const r = await resumes.findResume(userId, id);
  if (!r) throw notFound();
  return {
    ...summary(r),
    ...(r.score_breakdown && {
      breakdown: r.score_breakdown,
      gaps: r.gaps,
      skills: r.skills,
      issues: r.issues,
      suggestedRoles: r.suggested_roles,
      note: PRACTICE_NOTE,
    }),
    downloadUrl: r.storage_key === cleanKey(id) ? await downloadUrl(r.storage_key) : null,
    fileDeletedOn: r.pdf_delete_at,
  };
}

/** Both places, because the worker may have stopped halfway through moving the file. */
const deleteFiles = (id) => Promise.all([deleteFile(quarantineKey(id)), deleteFile(cleanKey(id))]);

/** Deletes the files before the row, so a failure cannot leave a file nobody knows about. */
export const remove = (userId, id) =>
  transaction(async (db) => {
    // The lock makes the worker wait. It then finds no row, and removes any file it just saved.
    if (!(await resumes.lockResume(db, userId, id))) throw notFound();
    await deleteFiles(id);
    await resumes.deleteResume(db, userId, id);
  });

/** Our side failed, not the student's file: give the upload back. */
export const failAndRefund = (id) =>
  transaction(async (db) => {
    const resume = await resumes.updateUnfinished(db, id, { status: 'failed' });
    if (resume) await refundDailySlot(db, resume.user_id, 'resumes', resume.created_at);
  });

/** Deletes a PDF that is past its date. The text and the analysis stay. */
export const deleteOldFile = (id) =>
  transaction(async (db) => {
    if (!(await resumes.lockResumeFile(db, id))) return;
    await deleteFiles(id);
    await resumes.forgetFile(db, id);
  });

/** Part of deleting an account. Throws if storage is down, so the account stays until a retry works. */
export async function deleteAllFiles(db, userId) {
  for (const id of await resumes.lockResumesWithFiles(db, userId)) await deleteFiles(id);
}
