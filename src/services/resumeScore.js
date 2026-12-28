import { findRole, matchKeywords } from '../utils/roles.js';

// Nobody has every skill, so this many of a role's 20 keywords earns full points.
const KEYWORDS_FOR_FULL_POINTS = 12;

const SECTIONS = [
  { name: 'Experience', points: 5, heading: /(work |professional |relevant )?(experience|employment|work history|internships?)/ },
  { name: 'Education', points: 4, heading: /(education|academics?|academic (background|details|qualifications?)|qualifications?)/ },
  { name: 'Skills', points: 3, heading: /((technical|key|core|professional) )?(skills|competencies|technologies|tech stack)( (and|&) \w+)?/ },
  { name: 'Projects', points: 3, heading: /((academic|personal|key|selected|major) )?projects/ },
];

const hasHeading = (text, heading) =>
  new RegExp(`^[^\\p{L}\\n]*(${heading.source})\\s*(:.*|[^\\p{L}\\n]*)$`, 'imu').test(text);

const list = (items) => items.join(', ');

/** Points that code can check by itself. Returns { items, issues }. */
export function scoreFacts({ text, links }, roleName) {
  const items = [];
  const issues = [];

  const role = findRole(roleName);
  if (role) {
    const { found, missing } = matchKeywords(role, text);
    items.push({
      item: 'keywords',
      label: 'Role keywords found',
      max: 20,
      points: Math.min(20, Math.round((20 * found.length) / KEYWORDS_FOR_FULL_POINTS)),
      reason: found.length ? `Found ${found.length}: ${list(found)}.` : 'None of the usual skills for this role were found.',
    });
    if (found.length < KEYWORDS_FOR_FULL_POINTS) {
      issues.push(`Skills often expected for this role that are not mentioned: ${list(missing)}. Add only those you really have.`);
    }
  }

  const missing = SECTIONS.filter((s) => !hasHeading(text, s.heading));
  items.push({
    item: 'sections',
    label: 'Standard sections present',
    max: 15,
    points: 15 - missing.reduce((sum, s) => sum + s.points, 0),
    reason: missing.length ? `No clear heading for: ${list(missing.map((s) => s.name))}.` : 'All standard sections were found.',
  });
  if (missing.length) issues.push(`Add a clear heading for: ${list(missing.map((s) => s.name))}.`);

  const all = `${text}\n${links.join('\n')}`;
  const contacts = [
    { name: 'email', points: 4, ok: /[\w.+-]+@[\w-]+\.[\w.-]+/.test(all) },
    { name: 'phone number', points: 3, ok: /(?<![\w/.-])\+?\(?\d(?:[\s().-]{0,2}\d){9,13}(?!\w)/.test(text) },
    { name: 'link to LinkedIn, GitHub or a portfolio', points: 3, ok: /linkedin\.com\/|github\.com\/|gitlab\.com\/|https?:\/\//i.test(all) },
  ];
  const absent = contacts.filter((c) => !c.ok);
  items.push({
    item: 'contact',
    label: 'Contact details and links',
    max: 10,
    points: 10 - absent.reduce((sum, c) => sum + c.points, 0),
    reason: absent.length ? `Not found: ${list(absent.map((c) => c.name))}.` : 'Email, phone number and a link were found.',
  });
  if (absent.length) issues.push(`Add your ${list(absent.map((c) => c.name))}.`);

  const words = text.match(/\S+/g).length;
  const lengthPoints = words >= 200 && words <= 1000 ? 5 : words >= 120 && words <= 1500 ? 3 : 0;
  items.push({
    item: 'length',
    label: 'Sensible length',
    max: 5,
    points: lengthPoints,
    reason: `About ${words} words. 200 to 1,000 is a good range.`,
  });
  if (lengthPoints < 5) issues.push(words < 200 ? 'The resume is short. Add more detail.' : 'The resume is long. Keep the most relevant parts.');

  return { items, issues };
}

/** Adds up the items. Without a keyword list only 80 points are possible, so they scale up to 100. */
export function totalScore(items) {
  const sum = (key) => items.reduce((total, item) => total + item[key], 0);
  return Math.round((100 * sum('points')) / sum('max'));
}
