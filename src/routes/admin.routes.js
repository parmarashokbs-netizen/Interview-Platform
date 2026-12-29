import { Router } from 'express';
import * as admin from '../controllers/admin.controller.js';
import { requireAdmin, requireLogin } from '../middlewares/auth.js';
import { limitByUser } from '../middlewares/rateLimit.js';
import { validateBody, validateId, validateQuery } from '../middlewares/validate.js';
import { pageSchema } from '../utils/pagination.js';
import { decisionSchema, disputeListSchema, questionSchema } from '../validators/admin.validators.js';

export const adminRouter = Router();

adminRouter.use(requireLogin, limitByUser('user'), requireAdmin);
adminRouter.param('id', validateId);

adminRouter.get('/users', validateQuery(pageSchema), admin.listUsers);
adminRouter.post('/questions', validateBody(questionSchema), admin.addQuestion);
adminRouter.get('/disputes', validateQuery(disputeListSchema), admin.listDisputes);
adminRouter.patch('/disputes/:id', validateBody(decisionSchema), admin.decideDispute);
