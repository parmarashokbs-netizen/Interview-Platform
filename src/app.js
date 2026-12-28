import express from 'express';
import helmet from 'helmet';
import { JSON_BODY_LIMIT } from './constants.js';
import { errorHandler, notFound } from './middlewares/errors.js';
import { limitByIp } from './middlewares/rateLimit.js';
import { requestContext } from './middlewares/request.js';
import { accountRouter } from './routes/account.routes.js';
import { authRouter } from './routes/auth.routes.js';
import { healthRouter } from './routes/health.routes.js';
import { interviewsRouter } from './routes/interviews.routes.js';
import { resumesRouter } from './routes/resumes.routes.js';
import { env } from './utils/env.js';

export const app = express();

app.set('trust proxy', env.TRUST_PROXY_HOPS);

app.use(requestContext);
app.use(helmet());
app.use(healthRouter);

app.use('/api', limitByIp('ip'), express.json({ limit: JSON_BODY_LIMIT }), (req, res, next) => {
  // Replies hold tokens and private data, so nothing on the way may keep a copy.
  res.set('Cache-Control', 'no-store');
  next();
});
app.use('/api/auth', authRouter);
app.use('/api/me', accountRouter);
app.use('/api/resumes', resumesRouter);
app.use('/api/interviews', interviewsRouter);

app.use(notFound);
app.use(errorHandler);
