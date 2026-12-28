import { insertAiCall } from '../models/aiCall.model.js';
import { countAiCall } from '../models/usage.model.js';
import { fakeAi } from '../utils/fakeAi.js';

/** The AI could not give a usable reply, even after a second try. */
export class AiError extends Error {}

function parse(schema, text) {
  try {
    const result = schema.safeParse(JSON.parse(text));
    if (result.success) return { output: result.data };
    const { path, message } = result.error.issues[0];
    return { problem: `${path.join('.')}: ${message}` };
  } catch {
    return { problem: 'The reply was not valid JSON.' };
  }
}

/** Asks the AI, checks its reply against `schema`, and tries once more with the error if it is wrong. */
export async function askAi({ userId, task, input, schema }, ai = fakeAi) {
  const { model, promptVersion } = ai;
  let problem;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const start = performance.now();
    let reply = {};
    let output;
    try {
      reply = await ai.generate(task, input, problem);
      ({ output, problem } = parse(schema, reply.text));
    } catch (err) {
      problem = err.message;
    }
    await countAiCall(userId);
    await insertAiCall({
      userId,
      task,
      model,
      promptVersion,
      inputTokens: reply.inputTokens,
      outputTokens: reply.outputTokens,
      durationMs: Math.round(performance.now() - start),
      error: problem,
      rawOutput: reply.text,
    });
    if (output) return { output, model, promptVersion };
  }
  throw new AiError(`AI task ${task} failed: ${problem}`);
}
