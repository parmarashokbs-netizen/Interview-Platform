import * as resumes from '../services/resume.service.js';

export async function checkUploadAllowed(req, res, next) {
  await resumes.checkUploadAllowed(req.user.id);
  next();
}

export async function uploadResume(req, res) {
  const resume = await resumes.upload(req.user.id, req.file.buffer, req.body.targetRole);
  res.status(202).json({ id: resume.id, status: resume.status });
}

export async function listResumes(req, res) {
  res.json(await resumes.list(req.user.id, req.validQuery));
}

export async function getResume(req, res) {
  res.json(await resumes.get(req.user.id, req.params.id));
}

export async function deleteResume(req, res) {
  await resumes.remove(req.user.id, req.params.id);
  res.sendStatus(204);
}
