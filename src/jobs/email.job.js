import { insertAuthToken } from '../models/token.model.js';
import { findUserById } from '../models/user.model.js';
import { randomToken, sha256 } from '../utils/crypto.js';
import { sendEmail } from '../utils/email.js';
import { env } from '../utils/env.js';

const IGNORE = 'If this was not you, you can ignore this email.';

/** Creates a one-time link. The token sits after "#", so it never reaches a server log. */
async function createLink(userId, purpose, page) {
  const token = randomToken();
  await insertAuthToken(userId, purpose, sha256(token));
  return `${env.APP_URL}/${page}#token=${token}`;
}

const EMAILS = {
  verify_email: async (user) =>
    !user.email_verified_at && {
      subject: 'Verify your email address',
      text: `Welcome! Open this link within 24 hours to verify your email address:\n\n${await createLink(user.id, 'verify_email', 'verify-email')}\n\n${IGNORE}`,
    },
  reset_password: async (user) => ({
    subject: 'Reset your password',
    text: `Open this link within 1 hour to choose a new password:\n\n${await createLink(user.id, 'reset_password', 'reset-password')}\n\n${IGNORE}`,
  }),
  account_exists: async () => ({
    subject: 'You already have an account',
    text: `Someone tried to sign up with your email address, but it already has an account.\n\nIf you cannot log in, reset your password here:\n\n${env.APP_URL}/forgot-password\n\n${IGNORE}`,
  }),
  password_changed: async () => ({
    subject: 'Your password was changed',
    text: `Your password was changed and every device was logged out.\n\nIf this was not you, reset your password now:\n\n${env.APP_URL}/forgot-password`,
  }),
};

export async function emailJob({ type, userId }) {
  // No user ID means someone asked about an email address we do not know.
  const user = userId && (await findUserById(userId));
  if (!user) return;
  const email = await EMAILS[type](user);
  if (email) await sendEmail({ to: user.email, ...email });
}
