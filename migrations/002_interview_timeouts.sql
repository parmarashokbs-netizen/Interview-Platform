-- Two timeouts in a row pause an interview. Any message, or continuing, starts the count again.
ALTER TABLE interview_sessions ADD COLUMN timeouts_in_row smallint NOT NULL DEFAULT 0 CHECK (timeouts_in_row >= 0);
