import { AppError } from '../utils/AppError.js';

function check(schema, value) {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const { path, message } = result.error.issues[0];
  throw new AppError('VALIDATION_ERROR', [path.join('.'), message].filter(Boolean).join(': '));
}

/** Replaces req.body with the checked version, or replies 400. */
export const validateBody = (schema) => (req, res, next) => {
  req.body = check(schema, req.body);
  next();
};

/** Puts the checked query string in req.validQuery (Express makes req.query read-only), or replies 400. */
export const validateQuery = (schema) => (req, res, next) => {
  req.validQuery = check(schema, req.query);
  next();
};

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** For router.param: an ID that cannot exist gets the same 404 as one that does not. */
export function validateId(req, res, next, id) {
  next(UUID.test(id) ? undefined : new AppError('NOT_FOUND', 'Not found.'));
}
