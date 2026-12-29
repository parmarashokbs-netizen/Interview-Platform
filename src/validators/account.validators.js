import { z } from 'zod';

/** One line of text, without control characters. */
export const cleanText = (max, min = 1) =>
  z.string().trim().min(min).max(max).regex(/^\P{Cc}*$/u, 'has characters that are not allowed');

export const targetRole = cleanText(100);

export const updateAccountSchema = z.strictObject({ targetRole });
