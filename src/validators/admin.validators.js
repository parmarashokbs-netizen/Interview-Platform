import { z } from 'zod';
import { pageSchema } from '../utils/pagination.js';
import { cleanText, targetRole } from './account.validators.js';
import { longText } from './interview.validators.js';

export const questionSchema = z.strictObject({
  role: targetRole,
  difficulty: z.enum(['easy', 'medium', 'hard']),
  topic: cleanText(100),
  text: longText(2000),
  hint: cleanText(120),
});

export const disputeListSchema = pageSchema.extend({
  status: z.enum(['open', 'accepted', 'rejected']).default('open'),
});

export const decisionSchema = z.strictObject({ status: z.enum(['accepted', 'rejected']) });
