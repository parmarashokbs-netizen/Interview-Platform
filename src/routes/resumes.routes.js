import { Router } from 'express';
import * as resumes from '../controllers/resume.controller.js';
import { requireLogin } from '../middlewares/auth.js';
import { limitByUser } from '../middlewares/rateLimit.js';
import { readUpload } from '../middlewares/upload.js';
import { validateBody, validateId, validateQuery } from '../middlewares/validate.js';
import { pageSchema } from '../utils/pagination.js';
import { uploadSchema } from '../validators/resume.validators.js';

export const resumesRouter = Router();

resumesRouter.use(requireLogin, limitByUser('user'));
resumesRouter.param('id', validateId);

resumesRouter.post('/', resumes.checkUploadAllowed, readUpload, validateBody(uploadSchema), resumes.uploadResume);
resumesRouter.get('/', validateQuery(pageSchema), resumes.listResumes);
resumesRouter.get('/:id', resumes.getResume);
resumesRouter.delete('/:id', resumes.deleteResume);
