import { verifyAccessToken } from '../services/auth.service.js';
import { AppError } from '../utils/AppError.js';

/** Sets req.user.id from the access token, or replies 401. */
export function requireLogin(req, res, next) {
  const [scheme, token] = (req.get('Authorization') ?? '').split(' ');
  if (scheme.toLowerCase() !== 'bearer' || !token) throw new AppError('UNAUTHENTICATED', 'Please log in.');
  req.user = { id: verifyAccessToken(token) };
  next();
}
