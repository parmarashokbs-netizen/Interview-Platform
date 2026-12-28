import { z } from 'zod';

const text = (max) => z.string().trim().min(1).max(max);
const rubricItem = (max) => z.object({ points: z.number().int().min(0).max(max), reason: text(500) });
const hint = text(120);

export const resumeReplySchema = z.object({
  impact: rubricItem(20),
  roleFit: rubricItem(20),
  clarity: rubricItem(10),
  skills: z.array(text(100)).max(40),
  gaps: z.array(text(100)).max(10),
  suggestedRoles: z.array(text(100)).min(1).max(3),
});

export const questionsReplySchema = z.object({
  questions: z.array(z.object({ topic: text(100), text: text(500), hint })).min(1).max(10),
});

const answer = z.object({
  label: z.literal('answer'),
  score: z.number().int().min(0).max(10),
  feedback: z.object({
    strengths: z.array(text(500)).max(5),
    gaps: z.array(text(500)).max(5),
    advice: text(1000),
  }),
  followUp: z.discriminatedUnion('ask', [
    z.object({ ask: z.literal(true), question: text(500), hint, topic: text(100) }),
    z.object({ ask: z.literal(false) }),
  ]),
});
const skip = z.object({ label: z.literal('skip') });
// Short, so a "rephrased" question has little room to give away the answer.
const reply = text(300);

export const messageReplySchema = z.discriminatedUnion('label', [
  answer,
  skip,
  z.object({ label: z.literal('hint') }),
  z.object({ label: z.literal('clarify'), reply }),
  z.object({ label: z.literal('off_topic') }),
]);
/** Used once a student has no messages left that are not answers. */
export const answerOnlySchema = z.discriminatedUnion('label', [answer, skip]);

export const reportReplySchema = z.object({ summary: text(1500), advice: z.array(text(500)).max(5) });
