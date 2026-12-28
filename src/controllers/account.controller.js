import * as account from '../services/account.service.js';
import { consumeLimit, refundLimit } from '../utils/rateLimit.js';

export async function getMe(req, res) {
  res.json(await account.getAccount(req.user.id));
}

export async function updateMe(req, res) {
  res.json(await account.updateAccount(req.user.id, req.body));
}

export async function deleteMe(req, res) {
  const key = `delete:${req.user.id}`;
  await consumeLimit('password', key);
  await account.checkOwnPassword(req.user.id, req.body.password);
  await refundLimit('password', key);
  res.status(202).json({ deletionDate: await account.requestDeletion(req.user.id) });
}

export async function cancelDeletion(req, res) {
  await account.cancelDeletion(req.user.id);
  res.sendStatus(204);
}
