-- Child tables reference (parent id, user_id), so a row can never link two students' data.

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL CHECK (length(email) <= 254),
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'candidate' CHECK (role IN ('candidate', 'admin')),
  target_role text,
  email_verified_at timestamptz,
  deletion_requested_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  family_id uuid NOT NULL,
  token_hash bytea NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  rotated_at timestamptz,
  revoked_at timestamptz,
  expires_at timestamptz NOT NULL
);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);
CREATE INDEX refresh_tokens_family_idx ON refresh_tokens (family_id);

CREATE TABLE auth_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
  token_hash bytea NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz,
  expires_at timestamptz NOT NULL
);
CREATE INDEX auth_tokens_user_idx ON auth_tokens (user_id);

CREATE TABLE usage_daily (
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  day date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date,
  resumes integer NOT NULL DEFAULT 0 CHECK (resumes >= 0),
  interviews integer NOT NULL DEFAULT 0 CHECK (interviews >= 0),
  ai_calls integer NOT NULL DEFAULT 0 CHECK (ai_calls >= 0),
  PRIMARY KEY (user_id, day)
);

CREATE TABLE resumes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'uploaded' CHECK (status IN
    ('uploaded', 'scanning', 'extracting', 'analyzing', 'done', 'rejected', 'unreadable', 'failed')),
  target_role text,
  storage_key text UNIQUE,
  pdf_delete_at timestamptz NOT NULL DEFAULT now() + interval '30 days',
  extracted_text text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id)
);
CREATE INDEX resumes_user_idx ON resumes (user_id, created_at DESC, id DESC);

CREATE TABLE resume_analyses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resume_id uuid NOT NULL,
  user_id uuid NOT NULL,
  scored_role text NOT NULL,
  ats_score smallint NOT NULL CHECK (ats_score BETWEEN 0 AND 100),
  score_breakdown jsonb NOT NULL,
  gaps jsonb NOT NULL DEFAULT '[]',
  skills jsonb NOT NULL DEFAULT '[]',
  issues jsonb NOT NULL DEFAULT '[]',
  suggested_roles jsonb NOT NULL DEFAULT '[]',
  prompt_version text NOT NULL,
  model text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (resume_id, user_id) REFERENCES resumes (id, user_id) ON DELETE CASCADE
);
CREATE INDEX resume_analyses_resume_idx ON resume_analyses (resume_id, created_at DESC);

-- Visible to every student through search: never store a resume-based question here.
CREATE TABLE questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role text NOT NULL,
  difficulty text NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
  topic text NOT NULL,
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 2000),
  hint text NOT NULL CHECK (length(hint) BETWEEN 1 AND 120),
  source text NOT NULL CHECK (source IN ('admin', 'ai')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  tsv tsvector GENERATED ALWAYS AS (to_tsvector('english'::regconfig, topic || ' ' || text)) STORED
);
-- md5 because long question text would exceed the btree row size limit.
CREATE UNIQUE INDEX questions_role_text_key ON questions (role, md5(lower(text)));
CREATE INDEX questions_pick_idx ON questions (role, difficulty) WHERE active;
CREATE INDEX questions_tsv_idx ON questions USING gin (tsv);

CREATE TABLE user_question_history (
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  question_id uuid NOT NULL REFERENCES questions ON DELETE CASCADE,
  times_seen integer NOT NULL DEFAULT 1 CHECK (times_seen > 0),
  best_score numeric(4, 2) CHECK (best_score BETWEEN 0 AND 10),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, question_id)
);

CREATE TABLE interview_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  resume_id uuid,
  role text NOT NULL,
  difficulty text NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
  status text NOT NULL DEFAULT 'preparing' CHECK (status IN
    ('preparing', 'in_progress', 'completed', 'failed', 'abandoned', 'expired', 'discarded')),
  config jsonb NOT NULL,
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  overall_score numeric(4, 2) CHECK (overall_score BETWEEN 0 AND 10),
  report jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id),
  CHECK ((status IN ('completed', 'failed', 'expired', 'discarded')) = (ended_at IS NOT NULL)),
  -- Deleting a resume keeps the interview but drops the link.
  FOREIGN KEY (resume_id, user_id) REFERENCES resumes (id, user_id) ON DELETE SET NULL (resume_id)
);
CREATE UNIQUE INDEX interview_sessions_one_unfinished ON interview_sessions (user_id)
  WHERE status IN ('preparing', 'in_progress', 'abandoned');
CREATE INDEX interview_sessions_user_idx ON interview_sessions (user_id, created_at DESC, id DESC);
CREATE INDEX interview_sessions_resume_idx ON interview_sessions (resume_id);

CREATE TABLE turns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL,
  user_id uuid NOT NULL,
  main_no smallint NOT NULL CHECK (main_no >= 1),
  followup_no smallint NOT NULL DEFAULT 0 CHECK (followup_no BETWEEN 0 AND 2),
  question_id uuid REFERENCES questions,
  topic text NOT NULL,
  question_text text NOT NULL,
  hint_text text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN
    ('pending', 'active', 'evaluating', 'evaluated', 'skipped', 'timed_out', 'evaluation_failed')),
  deadline_at timestamptz,
  remaining_ms integer CHECK (remaining_ms >= 0),
  side_messages smallint NOT NULL DEFAULT 0 CHECK (side_messages BETWEEN 0 AND 2),
  ai_failures smallint NOT NULL DEFAULT 0 CHECK (ai_failures BETWEEN 0 AND 2),
  raw_score smallint CHECK (raw_score BETWEEN 0 AND 10),
  hint_penalty smallint NOT NULL DEFAULT 0 CHECK (hint_penalty BETWEEN 0 AND 10),
  late_penalty_pct smallint NOT NULL DEFAULT 0 CHECK (late_penalty_pct BETWEEN 0 AND 100),
  final_score numeric(4, 2) GENERATED ALWAYS AS
    (CASE WHEN raw_score IS NOT NULL
      THEN greatest(0, raw_score - hint_penalty) * (100 - late_penalty_pct) / 100.0 END) STORED,
  feedback jsonb,
  prompt_version text,
  model text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id),
  UNIQUE (session_id, main_no, followup_no),
  CHECK (status <> 'active' OR deadline_at IS NOT NULL),
  CHECK (status <> 'evaluating' OR remaining_ms IS NOT NULL),
  CHECK (CASE
    WHEN status = 'evaluated' THEN raw_score IS NOT NULL
    WHEN status IN ('skipped', 'timed_out') THEN raw_score IS NOT NULL AND raw_score = 0
    ELSE raw_score IS NULL
  END),
  FOREIGN KEY (session_id, user_id) REFERENCES interview_sessions (id, user_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX turns_one_live ON turns (session_id) WHERE status IN ('active', 'evaluating');

CREATE TABLE turn_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turn_id uuid NOT NULL,
  user_id uuid NOT NULL,
  sender text NOT NULL CHECK (sender IN ('student', 'interviewer')),
  kind text NOT NULL CHECK (kind IN
    ('unlabelled', 'answer', 'clarify', 'hint', 'skip', 'off_topic', 'reply')),
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 4000),
  client_message_id uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  tsv tsvector GENERATED ALWAYS AS
    (CASE WHEN kind = 'answer' THEN to_tsvector('english'::regconfig, text) END) STORED,
  UNIQUE (turn_id, client_message_id),
  CHECK ((sender = 'interviewer') = (kind = 'reply')),
  CHECK ((sender = 'student') = (client_message_id IS NOT NULL)),
  FOREIGN KEY (turn_id, user_id) REFERENCES turns (id, user_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX turn_messages_one_answer ON turn_messages (turn_id) WHERE kind = 'answer';
CREATE INDEX turn_messages_tsv_idx ON turn_messages USING gin (tsv);

CREATE TABLE score_disputes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turn_id uuid NOT NULL UNIQUE,
  user_id uuid NOT NULL,
  reason text NOT NULL CHECK (length(reason) BETWEEN 1 AND 1000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (turn_id, user_id) REFERENCES turns (id, user_id) ON DELETE CASCADE
);

CREATE TABLE ai_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  task text NOT NULL CHECK (task IN ('questions', 'message', 'report', 'resume')),
  model text NOT NULL,
  prompt_version text NOT NULL,
  input_tokens integer,
  output_tokens integer,
  duration_ms integer NOT NULL,
  error text,
  raw_output text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_calls_user_idx ON ai_calls (user_id);
CREATE INDEX ai_calls_created_idx ON ai_calls (created_at);
