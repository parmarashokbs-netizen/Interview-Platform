import { DAILY_LIMITS, INTERVIEW_CONFIG } from '../constants.js';
import { pool, transaction } from '../db/postgres.js';
import { addJob } from '../db/queue.js';
import { findDisputes, insertDispute } from '../models/dispute.model.js';
import * as sessions from '../models/interview.model.js';
import { findResume } from '../models/resume.model.js';
import * as turns from '../models/turn.model.js';
import { getUsageToday, takeDailySlot } from '../models/usage.model.js';
import { lockUser } from '../models/user.model.js';
import { AppError } from '../utils/AppError.js';
import { quotaExceeded } from '../utils/dailyLimit.js';
import { toPage } from '../utils/pagination.js';
import { findRole } from '../utils/roles.js';
import { applyTimeLimits, goToNextTurn } from './turn.service.js';

const UNFINISHED = ['preparing', 'in_progress', 'abandoned'];

const notFound = () => new AppError('NOT_FOUND', 'Not found.');
const sessionEnded = () => new AppError('SESSION_ENDED', 'This interview has ended.');

const toNumber = (value) => (value === null ? null : Number(value));

const summary = (s) => ({
  id: s.id,
  role: s.role,
  difficulty: s.difficulty,
  status: s.status,
  overallScore: toNumber(s.overall_score),
  createdAt: s.created_at,
  endedAt: s.ended_at,
});

const publicMessage = (m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at });

/** What the student may see during an interview: the current turn only, and never a score. */
async function describe(db, session) {
  const turn = session.status === 'in_progress' ? await turns.findLiveTurn(db, session) : undefined;
  return {
    id: session.id,
    role: session.role,
    difficulty: session.difficulty,
    status: session.status,
    totalQuestions: session.config.mainQuestions,
    serverTime: new Date(),
    turn: turn
      ? {
          id: turn.id,
          questionNumber: turn.main_no,
          isFollowUp: turn.followup_no > 0,
          text: turn.question_text,
          status: turn.status,
          // Count down from this, not from the device's own clock.
          remainingMs: turn.status === 'active' ? turn.left_ms : turn.remaining_ms,
          hintsLeft: turn.hint_penalty > 0 || turn.side_messages >= session.config.sideMessages ? 0 : 1,
          messages: (await turns.listMessages([turn.id], db)).map(publicMessage),
        }
      : null,
  };
}

export async function start(userId, { difficulty, role, resumeId }) {
  const resume = resumeId && (await findResume(userId, resumeId));
  if (resumeId && !resume) throw notFound();
  if (resume && resume.status !== 'done') {
    throw new AppError('VALIDATION_ERROR', 'resumeId: this resume has not been analysed');
  }
  const usage = await getUsageToday(userId);
  if (usage.ai_calls >= DAILY_LIMITS.ai_calls) throw quotaExceeded('You have reached today’s AI limit.');

  return transaction(async (db) => {
    // The lock makes two clicks on Start take turns.
    const user = await lockUser(db, userId);
    if (!user) throw new AppError('UNAUTHENTICATED', 'Please log in.');
    if (user.deletion_date) {
      throw new AppError('ACCOUNT_PENDING_DELETION', 'Cancel your account deletion before starting an interview.');
    }
    const wanted = role ?? user.target_role;
    if (!wanted) throw new AppError('VALIDATION_ERROR', 'role: choose a role, or set your target role first');

    let existing = await sessions.lockUnfinished(db, userId);
    if (existing) existing = await applyTimeLimits(db, existing);
    if (existing && UNFINISHED.includes(existing.status)) {
      throw new AppError('ACTIVE_SESSION_EXISTS', 'Continue or discard your unfinished interview first.', {
        details: { session: summary(existing) },
      });
    }
    if (!(await takeDailySlot(db, userId, 'interviews'))) {
      throw quotaExceeded('You have used all of today’s interviews.');
    }
    const session = await sessions.insertSession(db, {
      userId,
      // The bank uses our own names, so "Back-End Engineer" must find "Backend developer".
      role: findRole(wanted)?.name ?? wanted,
      difficulty,
      resumeId,
      config: INTERVIEW_CONFIG,
    });
    await addJob(db, 'interview.prepare', { sessionId: session.id });
    return { id: session.id, status: session.status };
  });
}

/** Returns undefined if the student has no unfinished interview. */
export const getActive = (userId) =>
  transaction(async (db) => {
    let session = await sessions.lockUnfinished(db, userId);
    if (session) session = await applyTimeLimits(db, session);
    return session && UNFINISHED.includes(session.status) ? describe(db, session) : undefined;
  });

export async function resume(userId, id) {
  const result = await transaction(async (db) => {
    let session = await sessions.lockSession(db, userId, id);
    if (!session) throw notFound();
    session = await applyTimeLimits(db, session);
    if (!UNFINISHED.includes(session.status)) return undefined; // thrown below, so the limits are saved

    if (session.status === 'abandoned') {
      await sessions.touch(db, id);
      session = await sessions.setStatus(db, id, 'in_progress');
      const ranOut = await turns.findLiveTurn(db, session);
      if (ranOut) await turns.updateTurn(db, ranOut.id, { status: 'timed_out', raw_score: 0 });
      session = await goToNextTurn(db, session, 'Welcome back. Let’s continue.');
    }
    return describe(db, session);
  });
  if (!result) throw sessionEnded();
  return result;
}

export async function discard(userId, id) {
  const status = await transaction(async (db) => {
    let session = await sessions.lockSession(db, userId, id);
    if (!session) throw notFound();
    session = await applyTimeLimits(db, session);
    if (UNFINISHED.includes(session.status)) session = await sessions.setStatus(db, id, 'discarded');
    return session.status;
  });
  if (status !== 'discarded') throw sessionEnded();
}

export async function sendMessage(userId, sessionId, turnId, { clientMessageId, text }) {
  // Errors are returned, not thrown, once a time limit may have changed something worth saving.
  const error = await transaction(async (db) => {
    let session = await sessions.lockSession(db, userId, sessionId);
    const turn = session && (await turns.findTurn(db, session, turnId));
    if (!turn) throw notFound();
    if (await turns.findByClientId(db, turnId, clientMessageId)) return undefined; // a retry: already saved

    session = await applyTimeLimits(db, session);
    if (turn.status === 'active' && turn.overdue) {
      return new AppError('TURN_TIMED_OUT', 'Time ran out before this message arrived.');
    }
    if (!UNFINISHED.includes(session.status)) return sessionEnded();
    if (turn.status === 'evaluating') return new AppError('TURN_BUSY', 'Wait for the interviewer to reply.');
    if (turn.status !== 'active') return new AppError('TURN_NOT_ACTIVE', 'This question is no longer open.');

    const message = await turns.insertMessage(db, turn, {
      sender: 'student',
      kind: 'unlabelled',
      text,
      clientMessageId,
    });
    await turns.stopClock(db, turnId, session.config);
    await sessions.touch(db, sessionId);
    await addJob(db, 'turn.message', { sessionId, turnId, messageId: message.id });
    return undefined;
  });
  if (error) throw error;
  return { status: 'evaluating' };
}

export const list = async (userId, { limit, cursor }) =>
  toPage(await sessions.listSessions(userId, limit + 1, cursor), limit, summary);

/** The full report once it is ready. Before that only a summary, or the questions would leak. */
export async function get(userId, id) {
  const session = await sessions.findSession(userId, id);
  if (!session) throw notFound();
  if (!session.report) return { ...summary(session), report: null };

  const rows = await turns.listTurns(id);
  const ids = rows.map((t) => t.id);
  const [messages, disputes] = await Promise.all([turns.listMessages(ids), findDisputes(ids)]);
  return {
    ...summary(session),
    report: session.report,
    turns: rows.map((t) => ({
      id: t.id,
      questionNumber: t.main_no,
      followUpNumber: t.followup_no,
      topic: t.topic,
      text: t.question_text,
      status: t.status,
      rawScore: t.raw_score,
      hintPenalty: t.hint_penalty,
      latePenaltyPct: t.late_penalty_pct,
      finalScore: toNumber(t.final_score),
      feedback: t.feedback,
      disputeStatus: disputes.find((d) => d.turn_id === t.id)?.status ?? null,
      messages: messages.filter((m) => m.turn_id === t.id).map(publicMessage),
    })),
  };
}

/** Records that a student thinks a score is wrong. Asking again changes nothing. */
export async function dispute(userId, sessionId, turnId, reason) {
  const session = await sessions.findSession(userId, sessionId);
  const turn = session && (await turns.findTurn(pool, session, turnId));
  if (!turn) throw notFound();
  if (!session.report) {
    if (UNFINISHED.includes(session.status) || session.status === 'completed') {
      throw new AppError('INTERVIEW_IN_PROGRESS', 'You can dispute a score once your report is ready.');
    }
    throw sessionEnded();
  }
  if (turn.final_score === null) throw new AppError('VALIDATION_ERROR', 'This question was not scored.');

  const added = await insertDispute(turnId, userId, reason);
  const row = added ?? (await findDisputes([turnId]))[0];
  return { created: Boolean(added), dispute: { id: row.id, status: row.status, reason: row.reason, createdAt: row.created_at } };
}
