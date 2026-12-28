import { addJob } from '../db/queue.js';
import * as sessions from '../models/interview.model.js';
import { recordScore, recordSeen } from '../models/question.model.js';
import * as turns from '../models/turn.model.js';
import { refundDailySlot } from '../models/usage.model.js';

/*
 * The rules that move an interview forward. Every function here needs a transaction that has
 * already locked the session row.
 */

const LINES = {
  evaluated: 'Thanks, let’s continue.',
  skipped: 'No problem, let’s move on.',
  timed_out: 'Time ran out on the last question. Here is the next one.',
  evaluation_failed: 'I had trouble with that one, and it will not count. Let’s move on.',
};

const say = (db, turn, text) => turns.insertMessage(db, turn, { sender: 'interviewer', kind: 'reply', text });

/** Starts the next turn, opening with `line`. Completes the interview if there is none. */
export async function goToNextTurn(db, session, line) {
  const next = await turns.activateNextTurn(db, session);
  if (!next) {
    await addJob(db, 'interview.report', { sessionId: session.id });
    return sessions.setStatus(db, session.id, 'completed');
  }
  if (line) await say(db, next, line);
  if (next.question_id) await recordSeen(db, session.user_id, next.question_id);
  return session;
}

/** Ends a turn with a final status, and moves on. */
export async function finishTurn(db, session, turn, status, fields = {}) {
  const done = await turns.updateTurn(db, turn.id, { status, ...fields });
  if (done.question_id && done.final_score !== null) {
    await recordScore(db, session.user_id, done.question_id, done.final_score);
  }
  return goToNextTurn(db, session, LINES[status]);
}

/** The AI reply was not an answer, so the same turn goes on. */
export async function resumeTurn(db, turn, text, minMs) {
  await say(db, turn, text);
  await turns.restartClock(db, turn.id, minMs);
}

async function timeOut(db, session, turn) {
  const count = await sessions.countTimeout(db, session.id);
  // Pause instead of using up every question while nobody is there.
  if (count >= session.config.timeoutsBeforePause && (await turns.hasPendingTurn(db, session.id))) {
    await turns.updateTurn(db, turn.id, { status: 'timed_out', raw_score: 0 });
    return sessions.setStatus(db, session.id, 'abandoned');
  }
  return finishTurn(db, session, turn, 'timed_out', { raw_score: 0 });
}

/** Our side failed before or during the interview, so the student gets it back. */
export async function failSession(db, session) {
  await refundDailySlot(db, session.user_id, 'interviews', session.created_at);
  return sessions.setStatus(db, session.id, 'failed');
}

/**
 * Applies every time limit that has passed. Requests call this before they look at an interview,
 * so the rules hold even if the clean-up job has not run. Returns the up-to-date session.
 */
export async function applyTimeLimits(db, session) {
  if (session.status === 'preparing') return session.stuck ? failSession(db, session) : session;

  if (session.status === 'in_progress') {
    const turn = await turns.findLiveTurn(db, session);
    // While the AI is working the student is waiting for us, so nothing times out.
    if (turn?.status === 'active' && turn.overdue) {
      session = session.idle
        ? await sessions.setStatus(db, session.id, 'abandoned')
        : await timeOut(db, session, turn);
    }
  }
  // in_progress here means a reply that never came, so the turn itself could not time out.
  if (['in_progress', 'abandoned'].includes(session.status) && session.lapsed) {
    return sessions.setStatus(db, session.id, 'expired');
  }
  return session;
}
