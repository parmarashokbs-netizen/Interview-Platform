import './setup.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';

const { app } = await import('../src/app.js');
const { pool } = await import('../src/db/postgres.js');
const { describeApi, ROUTES } = await import('../src/openapi.js');
const { accountRouter } = await import('../src/routes/account.routes.js');
const { adminRouter } = await import('../src/routes/admin.routes.js');
const { authRouter } = await import('../src/routes/auth.routes.js');
const { healthRouter } = await import('../src/routes/health.routes.js');
const { interviewsRouter } = await import('../src/routes/interviews.routes.js');
const { resumesRouter } = await import('../src/routes/resumes.routes.js');
const { analyticsRouter, searchRouter } = await import('../src/routes/search.routes.js');

after(() => pool.end());

const MOUNTED = new Map([
  [healthRouter, ''], [authRouter, '/api/auth'], [accountRouter, '/api/me'], [resumesRouter, '/api/resumes'],
  [interviewsRouter, '/api/interviews'], [searchRouter, '/api/search'], [analyticsRouter, '/api/analytics'], [adminRouter, '/api/admin'],
]);

test('the API description lists exactly the routes that exist', () => {
  // A new router must be added above, or its routes would not be compared.
  const routers = app.router.stack.map((layer) => layer.handle).filter((handle) => handle.stack);
  assert.deepEqual(new Set(routers), new Set(MOUNTED.keys()));
  assert.ok(app.router.stack.every((layer) => !layer.route), 'routes belong in a router');

  const real = [];
  for (const [router, prefix] of MOUNTED) {
    for (const { route } of router.stack) {
      if (!route) continue;
      const path = (prefix + route.path).replace(/(.)\/$/, '$1').replace(/:(\w+)/g, '{$1}');
      for (const method of Object.keys(route.methods)) real.push(`${method} ${path}`);
    }
  }
  assert.deepEqual(ROUTES.map(([method, path]) => `${method} ${path}`).sort(), real.sort());
});

test('docs/openapi.json is up to date (npm run openapi)', () => {
  const saved = JSON.parse(readFileSync(new URL('../docs/openapi.json', import.meta.url), 'utf8'));
  assert.deepEqual(saved, JSON.parse(JSON.stringify(describeApi())));
});
