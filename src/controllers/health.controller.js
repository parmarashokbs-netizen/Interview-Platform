import { pool } from '../db/postgres.js';
import { AppError } from '../utils/AppError.js';

export async function getHealth(req, res) {
  try {
    await pool.query('SELECT 1');
  } catch (cause) {
    throw new AppError('SERVICE_UNAVAILABLE', 'The database is not reachable.', { cause });
  }
  res.json({ status: 'ok' });
}
