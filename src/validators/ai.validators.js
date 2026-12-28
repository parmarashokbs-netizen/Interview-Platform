import { z } from 'zod';

const shortText = z.string().trim().min(1).max(100);
const rubricItem = (max) => z.object({ points: z.number().int().min(0).max(max), reason: z.string().min(1).max(500) });

export const resumeReplySchema = z.object({
  impact: rubricItem(20),
  roleFit: rubricItem(20),
  clarity: rubricItem(10),
  skills: z.array(shortText).max(40),
  gaps: z.array(shortText).max(10),
  suggestedRoles: z.array(shortText).min(1).max(3),
});
