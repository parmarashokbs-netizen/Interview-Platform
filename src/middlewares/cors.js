import { env } from '../utils/env.js';

const ALLOWED = new URL(env.APP_URL).origin;

/** Lets our own frontend call the API from the browser, and no other website. */
export function cors(req, res, next) {
  res.vary('Origin');
  if (req.get('Origin') === ALLOWED) {
    res.set({
      'Access-Control-Allow-Origin': ALLOWED,
      'Access-Control-Allow-Credentials': 'true', // for the refresh cookie
      'Access-Control-Expose-Headers': 'Retry-After, X-Request-Id',
    });
    // The browser asks first, before it sends the real request.
    if (req.method === 'OPTIONS') {
      res.set({
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Max-Age': '600',
      });
      return res.sendStatus(204);
    }
  }
  next();
}
