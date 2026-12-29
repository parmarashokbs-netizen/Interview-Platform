import { DAILY_LIMITS } from '../constants.js';
import { transaction } from '../db/postgres.js';
import { discardUnfinished } from '../models/interview.model.js';
import { revokeAllLogins } from '../models/token.model.js';
import { getUsageToday } from '../models/usage.model.js';
import * as users from '../models/user.model.js';
import { AppError } from '../utils/AppError.js';
import { env } from '../utils/env.js';
import { checkPassword } from './auth.service.js';
import { deleteAllFiles } from './resume.service.js';

export async function getAccount(userId) {
  const [user, usage] = await Promise.all([users.findUserById(userId), getUsageToday(userId)]);
  // The account was deleted, but its access token has not expired yet.
  if (!user) throw new AppError('UNAUTHENTICATED', 'Please log in.');
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    targetRole: user.target_role,
    remainingToday: {
      resumes: Math.max(0, DAILY_LIMITS.resumes - usage.resumes),
      interviews: Math.max(0, DAILY_LIMITS.interviews - usage.interviews),
    },
    uploadsEnabled: env.UPLOADS_ENABLED,
    deletionDate: user.deletion_date,
  };
}

export async function updateAccount(userId, { targetRole }) {
  await users.setTargetRole(userId, targetRole);
  return getAccount(userId);
}

export const checkOwnPassword = async (userId, password) =>
  checkPassword(await users.findUserById(userId), password);

/** Starts the waiting period. Returns the date the account will be deleted. */
export const requestDeletion = (userId) =>
  transaction(async (db) => {
    await users.lockUser(db, userId);
    const user = await users.requestDeletion(db, userId);
    if (!user) throw new AppError('UNAUTHENTICATED', 'Please log in.');
    await revokeAllLogins(db, userId);
    await discardUnfinished(db, userId);
    return user.deletion_date;
  });

export const cancelDeletion = (userId) => users.cancelDeletion(userId);

/** Removes an account for good: first its files, then every row. This cannot be undone. */
export const deleteForever = (userId) =>
  transaction(async (db) => {
    if (!(await users.lockUserToDelete(db, userId))) return;
    await deleteAllFiles(db, userId);
    await users.deleteUser(db, userId);
  });
