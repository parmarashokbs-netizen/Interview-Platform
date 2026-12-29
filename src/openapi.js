import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { ERROR_STATUS } from './constants.js';
import { pageSchema } from './utils/pagination.js';
import { updateAccountSchema } from './validators/account.validators.js';
import { decisionSchema, disputeListSchema, questionSchema } from './validators/admin.validators.js';
import * as auth from './validators/auth.validators.js';
import { disputeSchema, messageSchema, startSchema } from './validators/interview.validators.js';
import { answerSearchSchema, questionSearchSchema } from './validators/search.validators.js';

/*
 * Describes the API in docs/openapi.json, for Postman and for the frontend. Run `npm run openapi`
 * after changing a route or a validator; tests/openapi.test.js fails until you do.
 */
const PUBLIC = { public: true };

// [method, path, what it does, success status, options]
export const ROUTES = [
  ['get', '/health', 'Is the API up and connected to its database?', 200, PUBLIC],

  ['post', '/api/auth/register', 'Sign up. Always the same reply, so it does not reveal who has an account', 201, { ...PUBLIC, body: auth.registerSchema }],
  ['post', '/api/auth/verify-email', 'Verify an email address with the token from the email', 204, { ...PUBLIC, body: auth.tokenSchema }],
  ['post', '/api/auth/resend-verification', 'Send the verification email again', 202, { ...PUBLIC, body: auth.emailSchema }],
  ['post', '/api/auth/login', 'Log in: returns an access token and sets the refresh cookie', 200, { ...PUBLIC, body: auth.loginSchema }],
  ['post', '/api/auth/refresh', 'Swap the refresh cookie for a new access token', 200, PUBLIC],
  ['post', '/api/auth/logout', 'Log out on this device', 204, PUBLIC],
  ['post', '/api/auth/logout-all', 'Log out on every device', 204],
  ['post', '/api/auth/forgot-password', 'Send a password reset email', 202, { ...PUBLIC, body: auth.emailSchema }],
  ['post', '/api/auth/reset-password', 'Set a new password with the token from the email', 204, { ...PUBLIC, body: auth.resetPasswordSchema }],

  ['get', '/api/me', 'My account, and what is left of today’s limits', 200],
  ['patch', '/api/me', 'Change my target role', 200, { body: updateAccountSchema }],
  ['delete', '/api/me', 'Ask for my account to be deleted, after a waiting period', 202, { body: auth.passwordSchema }],
  ['post', '/api/me/deletion/cancel', 'Cancel the deletion', 204],

  ['post', '/api/resumes', 'Upload a resume as multipart/form-data: "file" (a PDF) and optionally "targetRole". 503 while uploads are off', 202],
  ['get', '/api/resumes', 'My resumes', 200, { query: pageSchema }],
  ['get', '/api/resumes/{id}', 'One resume with its score', 200],
  ['delete', '/api/resumes/{id}', 'Delete a resume and its file', 204],

  ['post', '/api/interviews', 'Start an interview', 202, { body: startSchema }],
  ['get', '/api/interviews', 'My interviews', 200, { query: pageSchema }],
  ['get', '/api/interviews/active', 'The interview I am in, with the current question. 204 if there is none', 200],
  ['get', '/api/interviews/{id}', 'One interview, with its full report once that is ready', 200],
  ['post', '/api/interviews/{id}/continue', 'Go on with a paused interview', 200],
  ['post', '/api/interviews/{id}/discard', 'Give up an unfinished interview', 204],
  ['post', '/api/interviews/{id}/turns/{turnId}/messages', 'Send an answer, or ask something. Then poll /api/interviews/active for the reply', 202, { body: messageSchema }],
  ['post', '/api/interviews/{id}/turns/{turnId}/dispute', 'Say that a score is wrong. 200 if this one was already disputed', 201, { body: disputeSchema }],

  ['get', '/api/search/questions', 'Search the question bank. Closed during an interview', 200, { query: questionSearchSchema }],
  ['get', '/api/search/my-answers', 'Search my own answers. Closed during an interview', 200, { query: answerSearchSchema }],
  ['get', '/api/analytics/me', 'My average score by topic, and my scores over time', 200],

  ['get', '/api/admin/users', 'Admins only: the list of users', 200, { query: pageSchema }],
  ['post', '/api/admin/questions', 'Admins only: add a question to the bank', 201, { body: questionSchema }],
  ['get', '/api/admin/disputes', 'Admins only: disputes to decide', 200, { query: disputeListSchema }],
  ['patch', '/api/admin/disputes/{id}', 'Admins only: decide a dispute, for good', 200, { body: decisionSchema }],
];

const toJson = (schema) => {
  const { $schema, ...rest } = z.toJSONSchema(schema, { io: 'input' });
  return rest;
};

function operation([, path, summary, status, options = {}]) {
  const query = options.query && toJson(options.query);
  const parameters = [
    ...[...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({
      name, in: 'path', required: true, schema: { type: 'string', format: 'uuid' },
    })),
    ...Object.entries(query?.properties ?? {}).map(([name, schema]) => ({
      name, in: 'query', required: query.required?.includes(name) ?? false, schema,
    })),
  ];
  return {
    summary,
    ...(options.public && { security: [] }),
    ...(parameters.length && { parameters }),
    ...(options.body && { requestBody: { required: true, content: { 'application/json': { schema: toJson(options.body) } } } }),
    responses: { [status]: { description: 'Success' }, default: { $ref: '#/components/responses/Error' } },
  };
}

export function describeApi() {
  const paths = {};
  for (const route of ROUTES) (paths[route[1]] ??= {})[route[0]] = operation(route);
  return {
    openapi: '3.1.0',
    info: { title: 'AI Interview Platform', version: '1.0.0' },
    security: [{ accessToken: [] }],
    paths,
    components: {
      securitySchemes: { accessToken: { type: 'http', scheme: 'bearer' } },
      responses: {
        Error: {
          description: 'Every error has this shape. 429 also sends Retry-After, in seconds.',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['error'],
                properties: {
                  error: {
                    type: 'object',
                    required: ['code', 'message', 'requestId'],
                    properties: {
                      code: { enum: Object.keys(ERROR_STATUS) },
                      message: { type: 'string' },
                      requestId: { type: 'string' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(new URL('../docs/openapi.json', import.meta.url), `${JSON.stringify(describeApi(), null, 2)}\n`);
  console.log(`docs/openapi.json describes ${ROUTES.length} routes`);
}
