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
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),
    JWT_SECRET: z.string().min(43, 'must be at least 32 random bytes (43 characters)'),
    APP_URL: z.url({ protocol: /^https?$/ }).transform((url) => url.replace(/\/+$/, '')),
    BREVO_API_KEY: z.string().default(''),
    EMAIL_FROM: z.union([z.literal(''), z.email()]).default(''),
  })
  .superRefine((e, ctx) => {
    if (e.NODE_ENV !== 'production' && !e.BREVO_API_KEY) return;
    for (const name of ['BREVO_API_KEY', 'EMAIL_FROM']) {
      if (!e[name]) ctx.addIssue({ code: 'custom', path: [name], message: 'is needed to send email' });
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
