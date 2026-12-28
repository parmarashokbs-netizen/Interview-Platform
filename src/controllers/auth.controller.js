import { ACCESS_TOKEN_SECONDS } from '../constants.js';
import * as auth from '../services/auth.service.js';
import { AppError } from '../utils/AppError.js';
import { consumeLimit, refundLimit } from '../utils/rateLimit.js';

const COOKIE = 'refresh_token';
// The path must match where app.js mounts the auth routes, or the browser will not send the cookie.
const COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: 'strict', path: '/api/auth' };

const setRefreshCookie = (res, { refreshToken, refreshExpiresAt }) =>
  res.cookie(COOKIE, refreshToken, { ...COOKIE_OPTIONS, expires: refreshExpiresAt });

/** cookie-parser turns a value starting with "j:" into an object, so check the type. */
const readRefreshCookie = (req) =>
  typeof req.cookies[COOKIE] === 'string' ? req.cookies[COOKIE] : undefined;

export async function register(req, res) {
  await auth.register(req.body);
  res.status(201).json({ message: 'Check your email.' });
}

export async function verifyEmail(req, res) {
  await auth.verifyEmail(req.body);
  res.sendStatus(204);
}

export async function resendVerification(req, res) {
  await auth.requestEmail('verify_email', req.body.email);
  res.status(202).json({ message: 'If the account needs verifying, an email is on its way.' });
}

export async function forgotPassword(req, res) {
  await auth.requestEmail('reset_password', req.body.email);
  res.status(202).json({ message: 'If the account exists, an email is on its way.' });
}

export async function resetPassword(req, res) {
  await auth.resetPassword(req.body);
  res.sendStatus(204);
}

export async function login(req, res) {
  // Counted before checking and given back if correct, so parallel guesses cannot slip past.
  const keys = [`login-email:${req.body.email}`, `login-ip:${req.ip}`];
  await consumeLimit('password', ...keys);
  const checked = await auth.checkCredentials(req.body);
  await refundLimit('password', ...keys);

  const { user, accessToken, ...refreshToken } = await auth.startLogin(checked);
  setRefreshCookie(res, refreshToken);
  res.json({
    accessToken,
    expiresIn: ACCESS_TOKEN_SECONDS,
    user: { id: user.id, email: user.email, targetRole: user.target_role, deletionDate: user.deletion_date },
  });
}

export async function refresh(req, res) {
  const oldToken = readRefreshCookie(req);
  if (!oldToken) throw new AppError('UNAUTHENTICATED', 'Please log in.');
  const { accessToken, ...refreshToken } = await auth.refresh(oldToken);
  if (refreshToken.refreshToken) setRefreshCookie(res, refreshToken);
  res.json({ accessToken, expiresIn: ACCESS_TOKEN_SECONDS });
}

export async function logout(req, res) {
  const token = readRefreshCookie(req);
  if (token) await auth.logout(token);
  res.clearCookie(COOKIE, COOKIE_OPTIONS);
  res.sendStatus(204);
}

export async function logoutAll(req, res) {
  await auth.logoutAll(req.user.id);
  res.clearCookie(COOKIE, COOKIE_OPTIONS);
  res.sendStatus(204);
}
