export const discardUnfinished = (db, userId) =>
  db.query(
    `UPDATE interview_sessions SET status = 'discarded', ended_at = now()
     WHERE user_id = $1 AND status IN ('preparing', 'in_progress', 'abandoned')`,
    [userId],
  );
