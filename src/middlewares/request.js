import { randomUUID } from 'node:crypto';
import { context } from '../utils/context.js';
import { log } from '../utils/log.js';

/** Gives each request an ID and logs it when the response has been sent. */
export function requestContext(req, res, next) {
  const start = performance.now();
  req.id = randomUUID();
  res.set('X-Request-Id', req.id);
  res.on('finish', () =>
    log('info', 'request', {
      requestId: req.id,
      userId: req.user?.id,
      method: req.method,
      // The route pattern, not the URL, which could hold search text.
      route: req.route ? req.baseUrl + req.route.path : 'unmatched',
      status: res.statusCode,
      // How many addresses the proxies passed on: TRUST_PROXY_HOPS must match it.
      hops: req.get('X-Forwarded-For')?.split(',').length ?? 0,
      ms: Math.round(performance.now() - start),
    }),
  );
  context.run({ requestId: req.id }, next);
}
