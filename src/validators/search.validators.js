import { pageSchema } from '../utils/pagination.js';
import { cleanText, targetRole } from './account.validators.js';

export const answerSearchSchema = pageSchema.extend({ q: cleanText(200, 2) });
export const questionSearchSchema = answerSearchSchema.extend({ role: targetRole.optional() });
