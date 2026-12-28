import { ERROR_STATUS } from '../constants.js';

/** An error that is safe to show to the client. `cause` is logged, never sent. */
export class AppError extends Error {
  constructor(code, message, { cause, retryAfter } = {}) {
    super(message, { cause });
    this.code = code;
    this.status = ERROR_STATUS[code];
    this.retryAfter = retryAfter;
  }
}
