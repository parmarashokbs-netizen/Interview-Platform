import * as disputes from '../models/dispute.model.js';
import { insertQuestion } from '../models/question.model.js';
import { listUsers as findUsers } from '../models/user.model.js';
import { AppError } from '../utils/AppError.js';
import { toPage } from '../utils/pagination.js';
import { findRole } from '../utils/roles.js';

export const listUsers = async ({ limit, cursor }) =>
  toPage(await findUsers(limit + 1, cursor), limit, (u) => ({
    id: u.id,
    email: u.email,
    role: u.role,
    createdAt: u.created_at,
  }));

export async function addQuestion({ role, ...question }) {
  // Interviews look questions up by our own role names.
  const added = await insertQuestion({ ...question, role: findRole(role)?.name ?? role });
  if (!added) throw new AppError('VALIDATION_ERROR', 'text: this role already has this question');
  return added;
}

export const listDisputes = async ({ status, limit, cursor }) =>
  toPage(await disputes.listDisputes(status, limit + 1, cursor), limit, (d) => ({
    id: d.id,
    status: d.status,
    reason: d.reason,
    createdAt: d.created_at,
    role: d.role,
    difficulty: d.difficulty,
    topic: d.topic,
    question: d.question_text,
    answer: d.answer,
    turnStatus: d.turn_status,
    rawScore: d.raw_score,
    hintPenalty: d.hint_penalty,
    latePenaltyPct: d.late_penalty_pct,
    finalScore: Number(d.final_score),
    feedback: d.feedback,
  }));

/** Records the decision, which is final. The score itself does not change. */
export async function decideDispute(id, status) {
  const dispute = await disputes.setDisputeStatus(id, status);
  if (!dispute) {
    if (await disputes.disputeExists(id)) {
      throw new AppError('DISPUTE_ALREADY_DECIDED', 'This dispute was already decided.');
    }
    throw new AppError('NOT_FOUND', 'Not found.');
  }
  return dispute;
}
