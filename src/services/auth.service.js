import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { ACCESS_TOKEN_SECONDS, BCRYPT_COST } from '../constants.js';
import { pool, transaction } from '../db/postgres.js';
import { addJob } from '../db/queue.js';
import * as tokens from '../models/token.model.js';
import * as users from '../models/user.model.js';
import { AppError } from '../utils/AppError.js';
import { randomToken, sha256 } from '../utils/crypto.js';
import { env } from '../utils/env.js';

// Compared when the email is unknown, so both cases take the same time.
const DUMMY_HASH = bcrypt.hashSync(randomToken(), BCRYPT_COST);

const invalidCredentials = () => new AppError('INVALID_CREDENTIALS', 'Wrong email or password.');
const unauthenticated = () => new AppError('UNAUTHENTICATED', 'Please log in.');
const invalidToken = () =>
  new AppError('INVALID_OR_EXPIRED_TOKEN', 'This link is invalid or has expired. Please ask for a new one.');

const signAccessToken = (userId) =>
  jwt.sign({}, env.JWT_SECRET, { algorithm: 'HS256', subject: userId, expiresIn: ACCESS_TOKEN_SECONDS });

/** Returns the user ID in a valid access token, or throws UNAUTHENTICATED. */
export function verifyAccessToken(token) {
  try {
    return jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }).sub;
  } catch {
    throw unauthenticated();
  }
}

export async function register({ email, password }) {
  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  await transaction(async (db) => {
    const newId = await users.insertUser(db, email, passwordHash);
    if (newId) return addJob(db, 'email.send', { type: 'verify_email', userId: newId });
    const existing = await users.findUserByEmail(email, db);
    return addJob(db, 'email.send', { type: 'account_exists', userId: existing?.id });
  });
}

/** Queues a job even for an unknown email, so the reply time reveals nothing. */
export async function requestEmail(type, email) {
  const user = await users.findUserByEmail(email);
  await addJob(pool, 'email.send', { type, userId: user?.id });
}

/** Swaps a one-time token for its locked user, or throws. */
async function redeemAuthToken(db, token, purpose) {
  const hash = sha256(token);
  const userId = await tokens.findAuthTokenUserId(hash, purpose);
  // Lock the user before the token, so two links used at once cannot deadlock.
  if (!userId || !(await users.lockUser(db, userId)) || !(await tokens.useAuthToken(db, hash, purpose))) {
    throw invalidToken();
  }
  return userId;
}

export const verifyEmail = ({ token }) =>
  transaction(async (db) => {
    await users.markEmailVerified(db, await redeemAuthToken(db, token, 'verify_email'));
  });

export async function resetPassword({ token, newPassword }) {
  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_COST);
  await transaction(async (db) => {
    const userId = await redeemAuthToken(db, token, 'reset_password');
    await users.setPassword(db, userId, passwordHash);
    await users.markEmailVerified(db, userId);
    await tokens.useAllAuthTokens(db, userId, 'reset_password');
    await tokens.revokeAllLogins(db, userId);
    await addJob(db, 'email.send', { type: 'password_changed', userId });
  });
}

/** Returns the user if the password is right, or throws INVALID_CREDENTIALS. */
export async function checkPassword(user, password) {
  const correct = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !correct) throw invalidCredentials();
  return user;
}

export const checkCredentials = async ({ email, password }) =>
  checkPassword(await users.findUserByEmail(email), password);

/** Starts a new login for a user whose password was just checked. */
export const startLogin = (checked) =>
  transaction(async (db) => {
    const user = await users.lockUser(db, checked.id);
    // The password was reset while we were checking the old one.
    if (user?.password_hash !== checked.password_hash) throw invalidCredentials();
    if (!user.email_verified_at) {
      throw new AppError('EMAIL_NOT_VERIFIED', 'Please verify your email address first.');
    }
    const refreshToken = randomToken();
    const refreshExpiresAt = await tokens.insertRefreshToken(db, user.id, randomUUID(), sha256(refreshToken));
    return { user, accessToken: signAccessToken(user.id), refreshToken, refreshExpiresAt };
  });

/** Swaps a refresh token. There is no new refresh token when another tab just swapped it. */
export async function refresh(oldToken) {
  const hash = sha256(oldToken);
  const found = await tokens.findRefreshToken(hash);
  if (!found) throw unauthenticated();

  const result = await transaction(async (db) => {
    await users.lockUser(db, found.user_id);
    // Read again: it may have changed while we waited for the lock.
    const token = await tokens.findRefreshToken(hash, db);
    if (!token?.usable) throw unauthenticated();

    const accessToken = signAccessToken(token.user_id);
    if (token.in_grace) return { accessToken };
    if (token.rotated) {
      await tokens.revokeFamily(db, token.family_id);
      return { reused: true }; // not thrown here, because that would undo the line above
    }
    await tokens.markRotated(db, token.id);
    const refreshToken = randomToken();
    const refreshExpiresAt = await tokens.insertRefreshToken(
      db,
      token.user_id,
      token.family_id,
      sha256(refreshToken),
    );
    return { accessToken, refreshToken, refreshExpiresAt };
  });

  if (result.reused) throw new AppError('TOKEN_REUSE', 'This login was ended for safety. Please log in again.');
  return result;
}

export async function logout(refreshToken) {
  const found = await tokens.findRefreshToken(sha256(refreshToken));
  if (!found) return;
  await transaction(async (db) => {
    await users.lockUser(db, found.user_id);
    await tokens.revokeFamily(db, found.family_id);
  });
}

export const logoutAll = (userId) =>
  transaction(async (db) => {
    await users.lockUser(db, userId);
    await tokens.revokeAllLogins(db, userId);
  });
