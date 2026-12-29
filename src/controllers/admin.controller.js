import * as admin from '../services/admin.service.js';

export async function listUsers(req, res) {
  res.json(await admin.listUsers(req.validQuery));
}

export async function addQuestion(req, res) {
  res.status(201).json(await admin.addQuestion(req.body));
}

export async function listDisputes(req, res) {
  res.json(await admin.listDisputes(req.validQuery));
}

export async function decideDispute(req, res) {
  res.json(await admin.decideDispute(req.params.id, req.body.status));
}
