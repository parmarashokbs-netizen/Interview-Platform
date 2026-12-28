import { Router } from 'express';
import * as account from '../controllers/account.controller.js';
import { requireLogin } from '../middlewares/auth.js';
import { limitByUser } from '../middlewares/rateLimit.js';
import { validateBody } from '../middlewares/validate.js';
import { updateAccountSchema } from '../validators/account.validators.js';
import { passwordSchema } from '../validators/auth.validators.js';

export const accountRouter = Router();

accountRouter.use(requireLogin, limitByUser('user'));

accountRouter.get('/', account.getMe);
accountRouter.patch('/', validateBody(updateAccountSchema), account.updateMe);
accountRouter.delete('/', validateBody(passwordSchema), account.deleteMe);
accountRouter.post('/deletion/cancel', account.cancelDeletion);
