import { Router } from 'express';
import * as interviews from '../controllers/interview.controller.js';
import { requireLogin } from '../middlewares/auth.js';
import { limitByUser } from '../middlewares/rateLimit.js';
import { validateBody, validateId, validateQuery } from '../middlewares/validate.js';
import { pageSchema } from '../utils/pagination.js';
import { disputeSchema, messageSchema, startSchema } from '../validators/interview.validators.js';

export const interviewsRouter = Router();

interviewsRouter.use(requireLogin, limitByUser('user'));
interviewsRouter.param('id', validateId);
interviewsRouter.param('turnId', validateId);

interviewsRouter.post('/', validateBody(startSchema), interviews.startInterview);
interviewsRouter.get('/', validateQuery(pageSchema), interviews.listInterviews);
interviewsRouter.get('/active', interviews.getActiveInterview); // before /:id
interviewsRouter.get('/:id', interviews.getInterview);
interviewsRouter.post('/:id/continue', interviews.continueInterview);
interviewsRouter.post('/:id/discard', interviews.discardInterview);
interviewsRouter.post('/:id/turns/:turnId/messages', validateBody(messageSchema), interviews.sendMessage);
interviewsRouter.post('/:id/turns/:turnId/dispute', validateBody(disputeSchema), interviews.disputeScore);
