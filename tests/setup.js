import { basename } from 'node:path';
import pg from 'pg';

// Import this before any src file: it points the app at a fresh test database.
// Each test file gets its own, so files can run at the same time.
if (!process.env.DATABASE_URL) process.loadEnvFile('.env');
const adminUrl = process.env.DATABASE_URL;
const url = new URL(adminUrl);
if (!['localhost', '127.0.0.1'].includes(url.hostname)) {
  throw new Error('Tests drop and recreate their database, so they only run against localhost.');
}
const name = `interview_test_${basename(process.argv[1]).replace(/\W/g, '_').toLowerCase()}`;
url.pathname = `/${name}`;

// Keep this above the first `await`: other modules start loading there, and would read .env instead.
Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: url.href,
  // A fake key, so a test can never send a real email with the one in .env.
  BREVO_API_KEY: 'test-key',
  EMAIL_FROM: 'sender@example.com',
  GEMINI_API_KEY: '', // so tests use the fake AI even when .env has a real key
  APP_URL: 'http://localhost:5173',
  JWT_SECRET: 'x'.repeat(43),
  REDIS_URL: 'redis://localhost:6379/15',
  // Stand-ins in tests/resumeHelpers.js answer for both of these.
  UPLOADS_ENABLED: 'true',
  S3_ENDPOINT: 'http://storage.test/s3',
  S3_BUCKET: 'private',
  S3_ACCESS_KEY_ID: 'test-id',
  S3_SECRET_ACCESS_KEY: 'test-secret',
  CLAMAV_HOST: '127.0.0.1',
  // Lets each test act as a different IP through X-Forwarded-For.
  TRUST_PROXY_HOPS: '1',
});

const admin = new pg.Client({ connectionString: adminUrl });
await admin.connect();
await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
await admin.query(`CREATE DATABASE ${name}`);
await admin.end();
