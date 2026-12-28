import { z } from 'zod';
import { MESSAGE_MAX_CHARS } from '../constants.js';
import { targetRole } from './account.validators.js';

export const startSchema = z.strictObject({
  difficulty: z.enum(['easy', 'medium', 'hard']),
  role: targetRole.optional(),
  resumeId: z.guid().optional(),
});

export const messageSchema = z.strictObject({
  clientMessageId: z.guid(),
  text: z
    .string()
    .trim()
    .min(1)
    .max(MESSAGE_MAX_CHARS)
    .refine((value) => !value.includes('\0'), 'has characters that are not allowed'),
});
