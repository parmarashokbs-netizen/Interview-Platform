import { AppError } from '../utils/AppError.js';
import { log } from '../utils/log.js';

export function notFound(req, res, next) {
  next(new AppError('NOT_FOUND', 'Not found.'));
}

/** Turns errors raised by Express and its body parser into our own. */
function toAppError(err) {
  if (err instanceof AppError) return err;
  if (err.status === 413) return new AppError('PAYLOAD_TOO_LARGE', 'The request is too large.');
  if (err.status === 415) return new AppError('UNSUPPORTED_MEDIA_TYPE', 'Unsupported content type.');
  if (err.status >= 400 && err.status < 500) {
    return new AppError('VALIDATION_ERROR', 'The request could not be read.');
  }
  return new AppError('INTERNAL_ERROR', 'Something went wrong. Please try again.');
}

// Express recognises an error handler by its four parameters.
export function errorHandler(err, req, res, next) {
  const appError = toAppError(err);
  if (appError.status >= 500) {
    log('error', 'request_failed', { requestId: req.id, error: (err.cause ?? err).stack });
  }
  if (res.headersSent) return next(err);
  if (appError.retryAfter) res.set('Retry-After', String(appError.retryAfter));
  res.status(appError.status).json({
    error: { code: appError.code, message: appError.message, requestId: req.id, ...appError.details },
  });
}
