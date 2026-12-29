import { pool } from '../db/postgres.js';

/** Follow-ups count towards their main question, exactly as in the overall score. */
export const scoreByTopic = async (userId) =>
  (
    await pool.query(
      `SELECT min(topic) AS topic, round(avg(score), 2) AS average, count(*)::int AS questions FROM (
         SELECT min(t.topic) FILTER (WHERE t.followup_no = 0) AS topic, avg(t.final_score) AS score
         FROM turns t JOIN interview_sessions s ON s.id = t.session_id
         WHERE s.user_id = $1 AND s.report IS NOT NULL
         GROUP BY t.session_id, t.main_no HAVING avg(t.final_score) IS NOT NULL
       ) per_question
       GROUP BY lower(topic) ORDER BY average, lower(topic)`,
      [userId],
    )
  ).rows;

/** The latest 100 interviews, oldest first, ready to draw as a line. */
export const scoresOverTime = async (userId) =>
  (
    await pool.query(
      `SELECT * FROM (
         SELECT id, role, difficulty, overall_score, ended_at FROM interview_sessions
         WHERE user_id = $1 AND report IS NOT NULL AND overall_score IS NOT NULL
         ORDER BY ended_at DESC LIMIT 100
       ) latest ORDER BY ended_at`,
      [userId],
    )
  ).rows;
