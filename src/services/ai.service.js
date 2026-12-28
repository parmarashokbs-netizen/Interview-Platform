import { setTimeout as sleep } from 'node:timers/promises';
import { insertAiCall } from '../models/aiCall.model.js';
import { countAiCall } from '../models/usage.model.js';
import { env } from '../utils/env.js';
import { fakeAi } from '../utils/fakeAi.js';
import { gemini } from '../utils/gemini.js';
import { revealsPrompt } from '../utils/prompts.js';

const defaultAi = env.GEMINI_API_KEY ? gemini : fakeAi;
const RETRY_DELAYS_MS = [1000, 3000];

/** The AI could not give a usable reply, even after trying again. */
export class AiError extends Error {}

function parse(schema, text) {
  try {
    const result = schema.safeParse(JSON.parse(text));
    if (result.success) {
      if (revealsPrompt(result.data)) return { problem: 'It repeated the private rules.' };
      return { output: result.data };
    }
    const { path, message } = result.error.issues[0];
    return { problem: `${path.join('.')}: ${message}` };
  } catch {
    return { problem: 'The reply was not valid JSON.' };
  }
}

/**
 * Asks the AI and checks its reply against `schema`. A reply that fails the check is asked for once
 * more, with the reason. A timeout or a busy server is retried twice, with a growing delay. So there
 * are at most 4 calls, which fits inside the jobs' 2-minute limit. `onCall` runs after every call.
 */
export async function generateChecked({ task, input, schema, onCall }, ai = defaultAi) {
  const { model, promptVersion } = ai;
  let problem;
  let refused = 0;
  let retries = 0;
  for (;;) {
    const start = performance.now();
    let reply = {};
    let output;
    let failed;
    try {
      reply = await ai.generate(task, input, problem);
      reply.text = reply.text.replaceAll('\0', ''); // Postgres cannot store NUL
      ({ output, problem } = parse(schema, reply.text));
    } catch (err) {
      failed = err;
    }
    await onCall?.({
      task,
      model,
      promptVersion,
      inputTokens: reply.inputTokens,
      outputTokens: reply.outputTokens,
      durationMs: Math.round(performance.now() - start),
      error: failed?.message ?? problem,
      rawOutput: failed ? failed.rawOutput : reply.text,
    });
    if (output) return { output, model, promptVersion };
    if (failed) {
      if (!failed.retryable || retries === RETRY_DELAYS_MS.length) {
        throw new AiError(`AI task ${task} failed: ${failed.message}`);
      }
      await sleep(RETRY_DELAYS_MS[retries++]);
    } else if (++refused === 2) {
      throw new AiError(`AI task ${task} failed: ${problem}`);
    }
  }
}

/** Like generateChecked, and saves every call against the student's daily limit. */
export const askAi = ({ userId, ...request }, ai) =>
  generateChecked(
    {
      ...request,
      onCall: async (call) => {
        await countAiCall(userId);
        await insertAiCall({ userId, ...call });
      },
    },
    ai,
  );
