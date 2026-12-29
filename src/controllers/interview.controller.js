import * as interviews from '../services/interview.service.js';

export async function startInterview(req, res) {
  res.status(202).json(await interviews.start(req.user.id, req.body));
}

export async function getActiveInterview(req, res) {
  const active = await interviews.getActive(req.user.id);
  if (active) res.json(active);
  else res.sendStatus(204);
}

export async function continueInterview(req, res) {
  res.json(await interviews.resume(req.user.id, req.params.id));
}

export async function discardInterview(req, res) {
  await interviews.discard(req.user.id, req.params.id);
  res.sendStatus(204);
}

export async function sendMessage(req, res) {
  const { id, turnId } = req.params;
  res.status(202).json(await interviews.sendMessage(req.user.id, id, turnId, req.body));
}

export async function listInterviews(req, res) {
  res.json(await interviews.list(req.user.id, req.validQuery));
}

export async function getInterview(req, res) {
  res.json(await interviews.get(req.user.id, req.params.id));
}

export async function disputeScore(req, res) {
  const { id, turnId } = req.params;
  const { created, dispute } = await interviews.dispute(req.user.id, id, turnId, req.body.reason);
  res.status(created ? 201 : 200).json(dispute);
}
