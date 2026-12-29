import { isAdmin } from '../models/user.model.js';
import { verifyAccessToken } from '../services/auth.service.js';
import { AppError } from '../utils/AppError.js';

/** Sets req.user.id from the access token, or replies 401. */
export function requireLogin(req, res, next) {
  const [scheme, token] = (req.get('Authorization') ?? '').split(' ');
  if (scheme.toLowerCase() !== 'bearer' || !token) throw new AppError('UNAUTHENTICATED', 'Please log in.');
  req.user = { id: verifyAccessToken(token) };
  next();
}

/** Asks the database every time, so a removed admin loses access at once. Use after requireLogin. */
export async function requireAdmin(req, res, next) {
  if (!(await isAdmin(req.user.id))) throw new AppError('FORBIDDEN', 'Only an admin can do this.');
  next();
}
