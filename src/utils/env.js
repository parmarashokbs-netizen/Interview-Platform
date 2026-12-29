import { existsSync } from 'node:fs';
import { z } from 'zod';

// Variables already set by the host win over .env.
if (existsSync('.env')) process.loadEnvFile('.env');

const result = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']),
    PORT: z.coerce.number().int().min(0).max(65535).default(3000),
    PROCESS_TYPE: z.enum(['all', 'api', 'worker']).default('all'),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    DB_POOL_MAX: z.coerce.number().int().min(2).default(10),
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),
    JWT_SECRET: z.string().min(43, 'must be at least 32 random bytes (43 characters)'),
    APP_URL: z.url({ protocol: /^https?$/ }).transform((url) => url.replace(/\/+$/, '')),
    BREVO_API_KEY: z.string().default(''),
    EMAIL_FROM: z.union([z.literal(''), z.email()]).default(''),
    GEMINI_API_KEY: z.string().trim().default(''),
    GEMINI_MODEL: z.string().default('gemini-3.5-flash-lite'),
    UPLOADS_ENABLED: z.stringbool().default(false),
    S3_ENDPOINT: z.union([z.literal(''), z.url({ protocol: /^https?$/ })]).default(''),
    S3_REGION: z.string().default('us-east-1'),
    S3_BUCKET: z.string().default(''),
    S3_ACCESS_KEY_ID: z.string().default(''),
    S3_SECRET_ACCESS_KEY: z.string().default(''),
    CLAMAV_HOST: z.string().default(''),
    CLAMAV_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
  })
  .superRefine((e, ctx) => {
    const need = (names, message) => {
      for (const name of names) if (!e[name]) ctx.addIssue({ code: 'custom', path: [name], message });
    };
    if (e.NODE_ENV === 'production' || e.BREVO_API_KEY) {
      need(['BREVO_API_KEY', 'EMAIL_FROM'], 'is needed to send email');
    }
    if (e.NODE_ENV === 'production') {
      const db = new URL(e.DATABASE_URL);
      // Without it pg connects unencrypted, or to anyone who answers.
      if (!['localhost', '127.0.0.1'].includes(db.hostname) && db.searchParams.get('sslmode') !== 'verify-full') {
        ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'must end with ?sslmode=verify-full&sslrootcert=certs/supabase.crt' });
      }
      need(['GEMINI_API_KEY'], 'is needed, or students would get placeholder scores');
    }
    if (e.UPLOADS_ENABLED) {
      need(
        ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'CLAMAV_HOST'],
        'is needed when UPLOADS_ENABLED is true',
      );
    }
  })
  .safeParse(process.env);

if (!result.success) {
  // Names and reasons only: never print a secret's value.
  const problems = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
  console.error(`Invalid environment settings (see .env.example):\n${problems.join('\n')}`);
  process.exit(1);
}

export const env = result.data;
