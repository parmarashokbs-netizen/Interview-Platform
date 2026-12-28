import { pool, transaction } from '../db/postgres.js';
import { findSessionForJob, lockSessionForJob } from '../models/interview.model.js';
import { findResume } from '../models/resume.model.js';
import * as turns from '../models/turn.model.js';
import { AiError, askAi } from '../services/ai.service.js';
import { finishTurn, resumeTurn } from '../services/turn.service.js';
import { log } from '../utils/log.js';
import { answerOnlySchema, messageReplySchema } from '../validators/ai.validators.js';

// After our own failure the student needs time to send the answer again.
const MIN_MS_AFTER_FAILURE = 60_000;

/** The turn and message, if the message still needs a reply. Otherwise undefined. */
async function findWork(db, session, { turnId, messageId }) {
  if (session?.status !== 'in_progress') return undefined;
  const turn = await turns.findTurn(db, session, turnId);
  if (turn?.status !== 'evaluating') return undefined;
  const messages = await turns.listMessages([turnId], db);
  const latest = messages.findLast((m) => m.sender === 'student');
  if (latest?.id !== messageId || latest.kind !== 'unlabelled') return undefined;
  return { turn, messages, message: latest };
}

/** Runs `save` only if the message still needs a reply. */
const saveIfWanted = (data, save) =>
  transaction(async (db) => {
    const session = await lockSessionForJob(db, data.sessionId);
    const work = await findWork(db, session, data);
    if (work) await save(db, session, work);
  });

async function askAboutMessage(session, { turn, messages, message }) {
  const earlier = (await turns.listTurns(session.id)).filter(
    (t) => t.main_no < turn.main_no || (t.main_no === turn.main_no && t.followup_no < turn.followup_no),
  );
  const resume = session.resume_id && (await findResume(session.user_id, session.resume_id));
  const answerOnly = turn.side_messages >= session.config.sideMessages;
  return askAi({
    userId: session.user_id,
    task: 'message',
    // No later questions, scores, hint or lateness: the AI cannot reveal what it does not know.
    input: {
      role: session.role,
      difficulty: session.difficulty,
      resumeSkills: resume?.skills ?? [],
      earlierQuestions: earlier.map((t) => t.question_text),
      question: { topic: turn.topic, text: turn.question_text, isFollowUp: turn.followup_no > 0 },
      conversation: messages.filter((m) => m !== message).map((m) => ({ sender: m.sender, text: m.text })),
      message: message.text,
      answerOnly,
    },
    schema: answerOnly ? answerOnlySchema : messageReplySchema,
  });
}

async function saveAnswer(db, session, turn, { output, model, promptVersion }) {
  const { score, feedback, followUp } = output;
  const { followupMinScore, followupsPerQuestion } = session.config;
  if (followUp.ask && score >= followupMinScore && turn.followup_no < followupsPerQuestion) {
    const { topic, question, hint } = followUp;
    await turns.insertTurn(db, session, turn.main_no, turn.followup_no + 1, { topic, text: question, hint });
  }
  await finishTurn(db, session, turn, 'evaluated', {
    raw_score: score,
    feedback,
    model,
    prompt_version: promptVersion,
  });
}

async function saveSideMessage(db, session, turn, { label, reply }) {
  // Sent after the deadline: only an answer could still have counted.
  if (turn.remaining_ms === 0) {
    await finishTurn(db, session, turn, 'timed_out', { raw_score: 0, late_penalty_pct: 0 });
    return;
  }
  const fields = { side_messages: turn.side_messages + 1 };
  // Our own words, because most attempts to get at the prompt end here: no AI text reaches the student.
  if (label === 'off_topic') reply = 'I can only help with this interview. Let’s get back to the question.';
  if (label === 'hint') {
    const alreadyGiven = turn.hint_penalty > 0;
    reply = alreadyGiven ? 'I have already given you the hint for this question.' : turn.hint_text;
    if (!alreadyGiven) fields.hint_penalty = session.config.hintPenalty;
  }
  await turns.updateTurn(db, turn.id, fields);
  await resumeTurn(db, turn, reply);
}

/** The first failure in a turn asks for the answer again. The second leaves the turn out of the score. */
async function saveFailure(db, session, { turn }) {
  await turns.updateTurn(db, turn.id, { ai_failures: turn.ai_failures + 1 });
  if (turn.ai_failures === 0) {
    await resumeTurn(db, turn, 'I had trouble with that, please send your answer again.', MIN_MS_AFTER_FAILURE);
  } else {
    await finishTurn(db, session, turn, 'evaluation_failed');
  }
}

/** Labels one student message, then scores or answers it. It may run twice; only one run saves. */
export async function turnJob(data) {
  const session = await findSessionForJob(data.sessionId);
  const work = await findWork(pool, session, data);
  if (!work) return;

  let result;
  try {
    result = await askAboutMessage(session, work);
  } catch (err) {
    if (!(err instanceof AiError)) throw err;
    log('error', 'turn_ai_failed', { sessionId: data.sessionId, turnId: data.turnId, error: err.message });
    await failTurnJob(data);
    return;
  }
  await saveIfWanted(data, async (db, locked, { turn, message }) => {
    const { label } = result.output;
    await turns.labelMessage(db, message.id, label);
    if (label === 'answer') await saveAnswer(db, locked, turn, result);
    else if (label === 'skip') await finishTurn(db, locked, turn, 'skipped', { raw_score: 0, late_penalty_pct: 0 });
    else await saveSideMessage(db, locked, turn, result.output);
  });
}

/** Also runs when turn.message has used all its retries, so a turn can never wait for ever. */
export const failTurnJob = (data) => saveIfWanted(data, saveFailure);
