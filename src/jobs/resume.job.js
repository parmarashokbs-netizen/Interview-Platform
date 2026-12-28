import { pool, transaction } from '../db/postgres.js';
import { findUnfinished, insertAnalysis, updateUnfinished } from '../models/resume.model.js';
import { AiError, askAi } from '../services/ai.service.js';
import { cleanKey, failAndRefund, quarantineKey } from '../services/resume.service.js';
import { scoreFacts, totalScore } from '../services/resumeScore.js';
import { log } from '../utils/log.js';
import { readPdf } from '../utils/readPdf.js';
import { ROLE_NAMES } from '../utils/roles.js';
import { deleteFile, getFile, putPdf } from '../utils/storage.js';
import { isClean } from '../utils/virusScan.js';
import { resumeReplySchema } from '../validators/ai.validators.js';

const AI_ITEMS = [
  { key: 'impact', label: 'Bullet points show impact and results', max: 20 },
  { key: 'roleFit', label: 'Experience fits the role', max: 20 },
  { key: 'clarity', label: 'Clear writing', max: 10 },
];

/** Moves a clean file out of quarantine. Returns false if the student deleted the resume meanwhile. */
async function release(id, file) {
  await putPdf(cleanKey(id), file);
  if (!(await updateUnfinished(pool, id, { status: 'extracting', storage_key: cleanKey(id) }))) {
    await deleteFile(cleanKey(id));
    return false;
  }
  await deleteFile(quarantineKey(id));
  return true;
}

async function analyse(resume, content) {
  const { output, model, promptVersion } = await askAi({
    userId: resume.user_id,
    task: 'resume',
    input: { text: content.text, role: resume.target_role, knownRoles: ROLE_NAMES },
    schema: resumeReplySchema,
  });
  // Without a chosen role, the score is measured against the best suggested one.
  const scoredRole = resume.target_role ?? output.suggestedRoles[0];
  const facts = scoreFacts(content, scoredRole);
  const breakdown = [
    ...facts.items,
    ...AI_ITEMS.map(({ key, label, max }) => ({ item: key, label, max, ...output[key] })),
  ];
  return { ...output, scoredRole, breakdown, issues: facts.issues, score: totalScore(breakdown), model, promptVersion };
}

/** Scans, reads and scores one resume. It may run twice, and stops if the resume is gone or finished. */
export async function resumeJob({ resumeId }) {
  const resume = await findUnfinished(resumeId);
  if (!resume) return;
  if (!(await updateUnfinished(pool, resumeId, { status: 'scanning' }))) return;

  const file = await getFile(resume.storage_key);
  if (!(await isClean(file))) {
    await Promise.all([deleteFile(quarantineKey(resumeId)), deleteFile(cleanKey(resumeId))]);
    await updateUnfinished(pool, resumeId, { status: 'rejected', storage_key: null });
    return;
  }
  if (!(await release(resumeId, file))) return;

  const content = await readPdf(file);
  if (!content) {
    await updateUnfinished(pool, resumeId, { status: 'unreadable' });
    return;
  }
  if (!(await updateUnfinished(pool, resumeId, { status: 'analyzing', extracted_text: content.text }))) return;

  let analysis;
  try {
    analysis = await analyse(resume, content);
  } catch (err) {
    if (!(err instanceof AiError)) throw err;
    log('error', 'resume_ai_failed', { resumeId, error: err.message });
    await failAndRefund(resumeId);
    return;
  }
  await transaction(async (db) => {
    if (await updateUnfinished(db, resumeId, { status: 'done' })) await insertAnalysis(db, resume, analysis);
  });
}

/** Runs once resume.process has used all its retries, for example because ClamAV stayed down. */
export const failResumeJob = ({ resumeId }) => failAndRefund(resumeId);
