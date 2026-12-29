-- For a student's latest questions, and for the admin's list of disputes.
CREATE INDEX turns_user_recent_idx ON turns (user_id, created_at DESC) WHERE followup_no = 0;
CREATE INDEX score_disputes_status_idx ON score_disputes (status, created_at DESC, id DESC);
