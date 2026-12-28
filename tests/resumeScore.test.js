import './setup.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { scoreFacts, totalScore } from '../src/services/resumeScore.js';
import { readPdf } from '../src/utils/readPdf.js';
import { findRole, matchKeywords, ROLE_NAMES } from '../src/utils/roles.js';

const points = (text, role = 'Backend developer', links = []) =>
  Object.fromEntries(scoreFacts({ text, links }, role).items.map((i) => [i.item, i.points]));

test('every role has 20 keywords and is found by its own name', () => {
  assert.equal(ROLE_NAMES.length, 8);
  for (const name of ROLE_NAMES) {
    assert.equal(findRole(name)?.name, name);
    assert.equal(findRole(name).keywords.length, 20, name);
  }
});

test('different spellings find the same role', () => {
  const cases = {
    'back-end engineer': 'Backend developer',
    'Junior Frontend Developer': 'Frontend developer',
    'MERN Stack Developer': 'Full-stack developer',
    devops: 'DevOps engineer',
    'Gen AI Engineer': 'AI engineer',
    'Machine Learning Engineer': 'Data scientist / ML engineer',
    'Android developer': 'Mobile app developer',
    'Business Analyst': 'Data analyst',
    backend: 'Backend developer',
    'Front-end': 'Frontend developer',
    'full stack': 'Full-stack developer',
    AI: 'AI engineer',
    android: 'Mobile app developer',
  };
  for (const [typed, name] of Object.entries(cases)) assert.equal(findRole(typed)?.name, name, typed);
  for (const typed of ['Chef', '', 'App', 'Developer', 'डेवलपर']) assert.equal(findRole(typed), undefined, typed);
});

test('keywords match whole words only', () => {
  const backend = findRole('Backend developer');
  const found = (text) => matchKeywords(backend, text).found;
  assert.deepEqual(found('JavaScript, the rest of the team, NoSQLite, digit'), []);
  assert.deepEqual(found('Java'), ['Java']);
  assert.deepEqual(found('Skills: C#, node.js.'), ['Node.js', 'Golang']);
  assert.deepEqual(found('(.NET) and CI/CD'), ['Golang', 'CI/CD']);
  assert.deepEqual(found('unit\ntesting'), ['unit testing']);
});

test('sections, contact details and length', () => {
  assert.equal(points('EDUCATION\nTechnical Skills: SQL\n• Projects\nWORK EXPERIENCE').sections, 15);
  assert.equal(points('I have experience and skills from projects during my education').sections, 0);
  assert.equal(points('a@b.co +91 98765-43210 https://me.dev').contact, 10);
  assert.equal(points('2019 - 2023, scored 95.5').contact, 0);
  assert.equal(points('see profile', undefined, ['https://github.com/me']).contact, 3);
  assert.deepEqual([50, 150, 500, 1200, 3000].map((n) => points('word '.repeat(n)).length), [0, 3, 5, 3, 0]);
});

test('a role without a keyword list is scored out of 80, scaled to 100', () => {
  const { items } = scoreFacts({ text: 'a@b.co', links: [] }, 'Pastry chef');
  assert.ok(!items.some((i) => i.item === 'keywords'));
  assert.equal(totalScore([{ points: 40, max: 50 }, { points: 20, max: 30 }]), 75);
  assert.equal(totalScore([{ points: 60, max: 100 }]), 60);
});

test('a PDF built to use up memory is refused and the app carries on', async () => {
  // 2 KB that unpacks to 700 MB.
  const data = deflateSync(deflateSync(Buffer.alloc(700e6, ' '), { level: 1 }));
  const pdf = Buffer.concat([
    Buffer.from(
      `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R>>endobj\n4 0 obj<</Length ${data.length}/Filter[/FlateDecode/FlateDecode]>>stream\n`,
    ),
    data,
    Buffer.from('\nendstream endobj\ntrailer<</Root 1 0 R>>'),
  ]);
  assert.equal(await readPdf(pdf), null);
});
