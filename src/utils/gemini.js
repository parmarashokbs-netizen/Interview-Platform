import { env } from './env.js';
import { PROMPT_VERSION, PROMPTS } from './prompts.js';

const API_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const TIMEOUT_MS = 15_000;

/** `retryable` failures may work in a moment. `rawOutput` is kept in ai_calls, never in the logs. */
const failure = (message, retryable, rawOutput) => Object.assign(new Error(message), { retryable, rawOutput });

/** Google documents {error: {code: 'quota_exceeded'}}, but some errors arrive in its older format, inside a list. */
function errorCode(reply) {
  const error = [reply].flat()[0]?.error;
  if (typeof error?.code === 'string') return error.code;
  return error?.details?.find((d) => d.reason)?.reason ?? error?.status ?? 'unknown';
}

async function post(body) {
  let res, text;
  try {
    res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (err) {
    throw failure(err.name === 'TimeoutError' ? 'Gemini took too long' : 'Gemini could not be reached', true);
  }
  let reply = {};
  try {
    reply = JSON.parse(text);
  } catch {
    // A proxy's error page, for example. Handled below like any other failure.
  }
  if (!res.ok) {
    const code = errorCode(reply);
    // The daily quota comes back at midnight Pacific time, not in a few seconds.
    const retryable = (res.status === 429 && code !== 'quota_exceeded') || res.status >= 500;
    throw failure(`Gemini replied ${res.status} (${code})`, retryable, text);
  }
  return reply;
}

export const gemini = {
  model: env.GEMINI_MODEL,
  promptVersion: PROMPT_VERSION,
  /** Returns the reply as text. `problem` says what was wrong with the previous reply. */
  async generate(task, input, problem) {
    const { system, format, answerOnlyFormat } = PROMPTS[task];
    const reply = await post({
      model: env.GEMINI_MODEL,
      store: false, // Google keeps a copy of each conversation by default
      system_instruction: problem ? `${system}\n\nYour last reply was refused: ${problem}. Fix this.` : system,
      input: JSON.stringify(input),
      generation_config: { thinking_level: 'low', max_output_tokens: 4096 },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: input.answerOnly ? answerOnlyFormat : format,
      },
    });
    const text = (reply.steps ?? [])
      .filter((step) => step.type === 'model_output')
      .flatMap((step) => step.content ?? [])
      .map((part) => part.text ?? '')
      .join('');
    return {
      text,
      inputTokens: reply.usage?.total_input_tokens,
      // Thinking is billed as output.
      outputTokens: reply.usage && (reply.usage.total_output_tokens ?? 0) + (reply.usage.total_thought_tokens ?? 0),
    };
  },
};
