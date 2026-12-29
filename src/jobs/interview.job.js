import { transaction } from '../db/postgres.js';
import * as sessions from '../models/interview.model.js';
import { pickQuestions } from '../models/question.model.js';
import { findResume } from '../models/resume.model.js';
import { insertTurn, listRecentQuestions, listTurns } from '../models/turn.model.js';
import { refundDailySlot } from '../models/usage.model.js';
import { AiError, askAi } from '../services/ai.service.js';
import { forgetAnalytics } from '../services/analytics.service.js';
import { failSession, goToNextTurn } from '../services/turn.service.js';
import { log } from '../utils/log.js';
import { questionsReplySchema, reportReplySchema } from '../validators/ai.validators.js';

/** Asks the AI, but returns undefined instead of failing: both jobs here can do without it. */
async function tryAi(request) {
  try {
    return (await askAi(request)).output;
  } catch (err) {
    if (!(err instanceof AiError)) throw err;
    log('error', 'interview_ai_failed', { task: request.task, error: err.message });
    return undefined;
  }
}

/**
 * Up to 2 questions about gaps in the resume, then bank questions this student has not seen, then
 * AI questions, then bank questions they saw longest ago. May return fewer than asked for.
 */
async function chooseQuestions(session) {
  const { mainQuestions, resumeQuestions } = session.config;
  const resume = session.resume_id && (await findResume(session.user_id, session.resume_id));
  const gaps = (resume?.gaps ?? []).slice(0, resumeQuestions);
  const bank = await pickQuestions(session.user_id, session.role, session.difficulty, mainQuestions);
  const unseen = bank.filter((q) => !q.seen);

  const count = Math.max(gaps.length, mainQuestions - unseen.length);
  const written = count
    ? await tryAi({
        userId: session.user_id,
        task: 'questions',
        input: {
          role: session.role,
          difficulty: session.difficulty,
          gaps,
          count,
          avoid: [...unseen.map((q) => q.text), ...(await listRecentQuestions(session.user_id))],
        },
        schema: questionsReplySchema,
      })
    : undefined;
  // AI questions have no bank ID and are never added to the bank: they can be based on a resume,
  // and nobody has reviewed them.
  const fromAi = (written?.questions ?? []).slice(0, count);

  const chosen = new Map();
  for (const q of [...fromAi.slice(0, gaps.length), ...unseen, ...fromAi.slice(gaps.length), ...bank]) {
    if (chosen.size < mainQuestions && !chosen.has(q.text.toLowerCase())) chosen.set(q.text.toLowerCase(), q);
  }
  return [...chosen.values()];
}

/** Picks the questions and starts the first one. */
export async function prepareJob({ sessionId }) {
  const session = await sessions.findSessionForJob(sessionId);
  if (session?.status !== 'preparing') return;
  const questions = await chooseQuestions(session);

  await transaction(async (db) => {
    const locked = await sessions.lockSessionForJob(db, sessionId);
    if (locked?.status !== 'preparing') return; // discarded, failed or already prepared
    if (questions.length < session.config.mainQuestions) {
      await failSession(db, locked);
      return;
    }
    for (const [i, question] of questions.entries()) await insertTurn(db, locked, i + 1, 0, question);
    await goToNextTurn(db, await sessions.setStatus(db, sessionId, 'in_progress'));
  });
}

/** Works out the overall score and writes the summary. */
export async function reportJob({ sessionId }) {
  const session = await sessions.findSessionForJob(sessionId);
  if (session?.status !== 'completed' || session.report) return;
  const overall = await sessions.calculateScore(sessionId);

  let written;
  if (overall !== null) {
    const turns = await listTurns(sessionId);
    written = await tryAi({
      userId: session.user_id,
      task: 'report',
      input: {
        role: session.role,
        difficulty: session.difficulty,
        turns: turns.map((t) => ({
          topic: t.topic,
          question: t.question_text,
          status: t.status,
          score: t.final_score === null ? null : Number(t.final_score),
          feedback: t.feedback,
        })),
      },
      schema: reportReplySchema,
    });
  }
  await transaction(async (db) => {
    await sessions.lockSessionForJob(db, sessionId);
    const report = { summary: written?.summary ?? null, advice: written?.advice ?? [] };
    const saved = await sessions.saveReport(db, sessionId, overall, report);
    // Not one answer could be scored: our failure, so the interview is given back.
    if (saved && overall === null) {
      await refundDailySlot(db, session.user_id, 'interviews', session.created_at);
    }
  });
  await forgetAnalytics(session.user_id);
}
