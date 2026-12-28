import cookieParser from 'cookie-parser';
import { Router } from 'express';
import * as auth from '../controllers/auth.controller.js';
import { requireLogin } from '../middlewares/auth.js';
import { limitByEmailAndIp, limitByIp, limitByUser } from '../middlewares/rateLimit.js';
import { validateBody } from '../middlewares/validate.js';
import { emailSchema, loginSchema, registerSchema, resetPasswordSchema, tokenSchema } from '../validators/auth.validators.js';

export const authRouter = Router();

authRouter.use(cookieParser());

authRouter.post('/register', validateBody(registerSchema), limitByIp('register'), auth.register);
authRouter.post('/verify-email', validateBody(tokenSchema), auth.verifyEmail);
authRouter.post('/resend-verification', validateBody(emailSchema), limitByEmailAndIp('resend'), auth.resendVerification);
authRouter.post('/login', validateBody(loginSchema), auth.login);
authRouter.post('/refresh', auth.refresh);
authRouter.post('/logout', auth.logout);
authRouter.post('/logout-all', requireLogin, limitByUser('user'), auth.logoutAll);
authRouter.post('/forgot-password', validateBody(emailSchema), limitByEmailAndIp('forgot'), auth.forgotPassword);
authRouter.post('/reset-password', validateBody(resetPasswordSchema), auth.resetPassword);
