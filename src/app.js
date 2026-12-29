import express from 'express';
import helmet from 'helmet';
import { JSON_BODY_LIMIT } from './constants.js';
import { cors } from './middlewares/cors.js';
import { errorHandler, notFound } from './middlewares/errors.js';
import { pages, publicFiles } from './middlewares/pages.js';
import { limitByIp } from './middlewares/rateLimit.js';
import { requestContext } from './middlewares/request.js';
import { accountRouter } from './routes/account.routes.js';
import { adminRouter } from './routes/admin.routes.js';
import { authRouter } from './routes/auth.routes.js';
import { healthRouter } from './routes/health.routes.js';
import { interviewsRouter } from './routes/interviews.routes.js';
import { resumesRouter } from './routes/resumes.routes.js';
import { analyticsRouter, searchRouter } from './routes/search.routes.js';
import { env } from './utils/env.js';

export const app = express();

app.set('trust proxy', env.TRUST_PROXY_HOPS);

app.use(requestContext);
app.use(helmet());
app.use(healthRouter);
app.use(publicFiles);

app.use('/api', cors, limitByIp('ip'), express.json({ limit: JSON_BODY_LIMIT }), (req, res, next) => {
  // Replies hold tokens and private data, so nothing on the way may keep a copy.
  res.set('Cache-Control', 'no-store');
  next();
});
app.use('/api/auth', authRouter);
app.use('/api/me', accountRouter);
app.use('/api/resumes', resumesRouter);
app.use('/api/interviews', interviewsRouter);
app.use('/api/search', searchRouter);
app.use('/api/analytics', analyticsRouter);
app.use('/api/admin', adminRouter);

app.use(pages);
app.use(notFound);
app.use(errorHandler);
