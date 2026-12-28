import { z } from 'zod';

export const updateAccountSchema = z.strictObject({
  targetRole: z.string().trim().min(1).max(100).regex(/^\P{Cc}*$/u, 'has characters that are not allowed'),
});
