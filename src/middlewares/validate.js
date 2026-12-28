import { AppError } from '../utils/AppError.js';

/** Replaces req.body with the checked version, or replies 400. */
export const validateBody = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body);
  if (!result.success) {
    const { path, message } = result.error.issues[0];
    throw new AppError('VALIDATION_ERROR', [path.join('.'), message].filter(Boolean).join(': '));
  }
  req.body = result.data;
  next();
};
