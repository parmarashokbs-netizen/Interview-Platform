import * as search from '../models/search.model.js';
import { AppError } from '../utils/AppError.js';
import { toPage } from '../utils/pagination.js';
import { findRole } from '../utils/roles.js';
import { getActive } from './interview.service.js';

const toNumber = (value) => (value === null ? null : Number(value));

/** A paused interview counts too, or a student could pause one to look up the answers. */
async function refuseDuringInterview(userId) {
  if (await getActive(userId)) {
    throw new AppError('INTERVIEW_IN_PROGRESS', 'Finish or discard your interview before searching.');
  }
}

export async function searchQuestions(userId, { q, role, limit, cursor }) {
  await refuseDuringInterview(userId);
  const wanted = role && (findRole(role)?.name ?? role);
  const rows = await search.searchQuestions(userId, { q, role: wanted, limit: limit + 1, cursor });
  return toPage(rows, limit, (r) => ({
    id: r.id,
    role: r.role,
    difficulty: r.difficulty,
    topic: r.topic,
    text: r.text,
    practised: r.times_seen !== null,
    timesSeen: r.times_seen ?? 0,
    bestScore: toNumber(r.best_score),
  }));
}

export async function searchAnswers(userId, { q, limit, cursor }) {
  await refuseDuringInterview(userId);
  const rows = await search.searchAnswers(userId, { q, limit: limit + 1, cursor });
  return toPage(rows, limit, (r) => ({
    id: r.id,
    interviewId: r.session_id,
    turnId: r.turn_id,
    topic: r.topic,
    question: r.question_text,
    answer: r.text,
    finalScore: toNumber(r.final_score),
    answeredAt: r.created_at,
  }));
}
