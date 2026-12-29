import { z } from 'zod';
import { MESSAGE_MAX_CHARS } from '../constants.js';
import { targetRole } from './account.validators.js';

export const startSchema = z.strictObject({
  difficulty: z.enum(['easy', 'medium', 'hard']),
  role: targetRole.optional(),
  resumeId: z.guid().optional(),
});

/** Text that may have several lines. */
export const longText = (max) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !value.includes('\0'), 'has characters that are not allowed');

export const messageSchema = z.strictObject({ clientMessageId: z.guid(), text: longText(MESSAGE_MAX_CHARS) });

export const disputeSchema = z.strictObject({ reason: longText(1000) });
