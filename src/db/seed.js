import { pool } from './postgres.js';
import { STARTER_QUESTIONS } from './starterQuestions.js';

// Safe to run again: new questions are added, and a changed topic, level or hint is updated.
// Changing a question's text adds a new question; the old one stays until you set active = false.
let count = 0;
try {
  for (const [role, levels] of Object.entries(STARTER_QUESTIONS)) {
    for (const [difficulty, questions] of Object.entries(levels)) {
      for (const [topic, text, hint] of questions) {
        await pool.query(
          `INSERT INTO questions (role, difficulty, topic, text, hint, source) VALUES ($1, $2, $3, $4, $5, 'ai')
           ON CONFLICT (role, md5(lower(text)))
           DO UPDATE SET difficulty = EXCLUDED.difficulty, topic = EXCLUDED.topic, hint = EXCLUDED.hint`,
          [role, difficulty, topic, text, hint],
        );
        count++;
      }
    }
  }
  console.log(`${count} starter questions are in the question bank`);
} finally {
  await pool.end();
}
