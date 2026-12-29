import { Router } from 'express';
import * as search from '../controllers/search.controller.js';
import { requireLogin } from '../middlewares/auth.js';
import { limitByUser } from '../middlewares/rateLimit.js';
import { validateQuery } from '../middlewares/validate.js';
import { answerSearchSchema, questionSearchSchema } from '../validators/search.validators.js';

export const searchRouter = Router();
searchRouter.use(requireLogin, limitByUser('user'));
searchRouter.get('/questions', validateQuery(questionSearchSchema), search.searchQuestions);
searchRouter.get('/my-answers', validateQuery(answerSearchSchema), search.searchAnswers);

export const analyticsRouter = Router();
analyticsRouter.use(requireLogin, limitByUser('user'));
analyticsRouter.get('/me', search.getMyAnalytics);
