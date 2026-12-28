import { z } from 'zod';
import { targetRole } from './account.validators.js';

export const uploadSchema = z.strictObject({ targetRole: targetRole.optional() });
