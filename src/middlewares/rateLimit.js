import { consumeLimit } from '../utils/rateLimit.js';

export const limitByIp = (name) => async (req, res, next) => {
  await consumeLimit(name, `ip:${req.ip}`);
  next();
};

/** Use after requireLogin. */
export const limitByUser = (name) => async (req, res, next) => {
  await consumeLimit(name, `user:${req.user.id}`);
  next();
};

/** Counts per email and per IP. Use after the body has been checked. */
export const limitByEmailAndIp = (name) => async (req, res, next) => {
  await consumeLimit(name, `email:${req.body.email}`, `ip:${req.ip}`);
  next();
};
