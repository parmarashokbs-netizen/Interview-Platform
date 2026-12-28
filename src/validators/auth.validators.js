import { z } from 'zod';

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const token = z.string().min(1).max(200);
const currentPassword = z.string().min(1).max(200);

// Measured in bytes, because bcrypt ignores everything after byte 72.
const newPassword = z.string().refine(
  (value) => {
    const bytes = Buffer.byteLength(value);
    return bytes >= 10 && bytes <= 72;
  },
  { message: 'must be 10 to 72 bytes long' },
);

export const registerSchema = z.strictObject({ email, password: newPassword });
export const loginSchema = z.strictObject({ email, password: currentPassword });
export const emailSchema = z.strictObject({ email });
export const tokenSchema = z.strictObject({ token });
export const resetPasswordSchema = z.strictObject({ token, newPassword });
export const passwordSchema = z.strictObject({ password: currentPassword });
