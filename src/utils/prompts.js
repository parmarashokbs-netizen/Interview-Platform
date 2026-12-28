import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { questionsReplySchema, reportReplySchema, resumeReplySchema } from '../validators/ai.validators.js';

// The real instructions are not in git, because this repository is public and they decide the scores.
// The second place is where Render puts Secret Files.
const PRIVATE = ['prompts.private.mjs', '/etc/secrets/prompts.private.mjs'].find((path) => existsSync(path));
if (!PRIVATE && process.env.NODE_ENV === 'production') {
  throw new Error('prompts.private.mjs is missing: the example prompts are too simple to score real students.');
}
const { MESSAGE, QUESTIONS, REPORT, RESUME } = await import(
  PRIVATE ? pathToFileURL(resolve(PRIVATE)) : '../../prompts.example.mjs'
);

/** Our Zod schema as JSON Schema, without the size rules: Google advises leaving those out. Zod still checks them. */
function toFormat(schema) {
  const { $schema, ...format } = z.toJSONSchema(schema, {
    override: ({ jsonSchema }) => {
      for (const key of ['minItems', 'maxItems', 'minLength', 'maxLength']) delete jsonSchema[key];
    },
  });
  return format;
}

const nullable = (type) => ({ type: [type, 'null'] });
const object = (properties) => ({ type: 'object', properties, required: Object.keys(properties) });
const strings = { type: 'array', items: { type: 'string' } };

// Written out flat, because Gemini handles one simple object more reliably than a choice of objects.
// Gemini fills these in order, so the score follows from the claims and the reasons. "claims" is not saved: it is
// there so that bad grammar or a name does not change the score.
const messageFormat = (labels) =>
  object({
    label: { type: 'string', enum: labels },
    claims: { type: ['array', 'null'], items: { type: 'string' } },
    feedback: { anyOf: [object({ strengths: strings, gaps: strings, advice: { type: 'string' } }), { type: 'null' }] },
    score: { ...nullable('integer'), minimum: 0, maximum: 10 },
    followUp: object({
      ask: { type: 'boolean' },
      question: nullable('string'),
      hint: nullable('string'),
      topic: nullable('string'),
    }),
    reply: nullable('string'),
  });

const ANY_LABEL = messageFormat(['answer', 'clarify', 'hint', 'skip', 'off_topic']);
const ANSWER_ONLY = messageFormat(['answer', 'skip']);

export const PROMPTS = {
  message: { system: MESSAGE, format: ANY_LABEL, answerOnlyFormat: ANSWER_ONLY },
  questions: { system: QUESTIONS, format: toFormat(questionsReplySchema) },
  report: { system: REPORT, format: toFormat(reportReplySchema) },
  resume: { system: RESUME, format: toFormat(resumeReplySchema) },
};

// Letters only, so changing the spacing, punctuation or capitals does not hide a copy.
const lettersOf = (text) => text.normalize('NFKD').toLowerCase().replace(/[^a-z]/g, '');
const PRIVATE_TEXT = Object.values(PROMPTS).map((prompt) => lettersOf(prompt.system));
const LEAK_LETTERS = 40; // about 8 words: long enough that normal sentences do not match by chance

/**
 * True if an AI reply contains a piece of our prompts.
 * shortcut: finds copied text, not a translation or a summary; the prompts and `npm run eval` cover those.
 */
export function revealsPrompt(output) {
  if (Array.isArray(output)) return output.some(revealsPrompt);
  if (output && typeof output === 'object') return Object.values(output).some(revealsPrompt);
  if (typeof output !== 'string') return false;
  const letters = lettersOf(output);
  for (let i = 0; i + LEAK_LETTERS <= letters.length; i++) {
    const piece = letters.slice(i, i + LEAK_LETTERS);
    if (PRIVATE_TEXT.some((text) => text.includes(piece))) return true;
  }
  return false;
}

/** Saved with every score. It changes by itself whenever a prompt or a format changes. */
export const PROMPT_VERSION = createHash('sha256').update(JSON.stringify(PROMPTS)).digest('hex').slice(0, 10);
