export const JSON_BODY_LIMIT = '50kb';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const ACCESS_TOKEN_SECONDS = 15 * MINUTE;
export const REFRESH_TOKEN_SECONDS = 7 * DAY;
export const LOGIN_MAX_SECONDS = 30 * DAY;
// A token swapped this recently means two tabs refreshed together, not theft.
export const REFRESH_GRACE_SECONDS = 10;
export const AUTH_TOKEN_SECONDS = { verify_email: DAY, reset_password: HOUR };
// Higher is safer but slower; the free host has very little CPU.
export const BCRYPT_COST = 10;

export const DELETION_WAIT_DAYS = 7;
/** How long other data is kept. PDFs have their own date: resumes.pdf_delete_at. */
export const KEEP_DAYS = {
  unverifiedAccounts: 7,
  unfinishedInterviews: 1, // expired, discarded or failed, counted from when they ended
  rawAiOutput: 7,
};
export const DAILY_LIMITS = { resumes: 3, interviews: 2, ai_calls: 100 };

export const RESUME_MAX_BYTES = 5 * 1024 * 1024;
export const RESUME_MAX_PAGES = 10;
export const RESUME_MAX_CHARS = 50_000;
// Less text than this usually means a scanned image.
export const RESUME_MIN_CHARS = 200;
export const DOWNLOAD_LINK_SECONDS = 5 * MINUTE;

// Copied into each interview when it starts, so a change here cannot affect one that is running.
export const INTERVIEW_CONFIG = {
  mainQuestions: 5,
  resumeQuestions: 2, // at most this many come from the resume
  followupsPerQuestion: 2, // the database also allows no more than 2
  followupMinScore: 4,
  sideMessages: 2, // messages that are not answers; the database also allows no more than 2
  hintPenalty: 1,
  turnSeconds: 3 * MINUTE,
  graceSeconds: 5, // late, but no penalty
  lateSeconds: 30, // later than this is refused
  latePenaltyPct: 20,
  timeoutsBeforePause: 2,
};
export const MESSAGE_MAX_CHARS = 4000;

export const ANALYTICS_CACHE_SECONDS = HOUR;

export const PAGE_SIZE = { default: 20, max: 50 };

// Each limit is a list of [requests, seconds]; all of them must pass.
export const RATE_LIMITS = {
  // High, because a whole campus can share one IP while polling every 1-2 seconds.
  ip: [[1200, MINUTE]],
  user: [[180, MINUTE]],
  register: [[5, HOUR]],
  resend: [[1, MINUTE], [3, HOUR]],
  forgot: [[1, MINUTE], [3, HOUR]],
  password: [[5, 15 * MINUTE]], // failures only
};

// Every error code the API can return, with its HTTP status.
export const ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  INVALID_OR_EXPIRED_TOKEN: 400,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  TOKEN_REUSE: 401,
  FORBIDDEN: 403,
  EMAIL_NOT_VERIFIED: 403,
  ACCOUNT_PENDING_DELETION: 403,
  NOT_FOUND: 404,
  ACTIVE_SESSION_EXISTS: 409,
  TURN_BUSY: 409,
  TURN_NOT_ACTIVE: 409,
  TURN_TIMED_OUT: 409,
  SESSION_ENDED: 409,
  INTERVIEW_IN_PROGRESS: 409,
  DISPUTE_ALREADY_DECIDED: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  RATE_LIMITED: 429,
  QUOTA_EXCEEDED: 429,
  INTERNAL_ERROR: 500,
  SERVICE_UNAVAILABLE: 503,
};
