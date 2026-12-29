import { api } from '../api.js';
import { actionButton, ask, field, form, formatDate, h, heading, pagedList, score } from '../dom.js';
import { ROLE_NAMES } from '../roles.js';
import { feedbackView, penalties } from './report.js';

function disputeView(d) {
  const outcome = h('p', { role: 'status' });
  const decide = (status, question, yes) => async () => {
    if (!(await ask(question, yes))) return;
    await api('PATCH', `/admin/disputes/${d.id}`, { status });
    buttons.replaceWith(outcome);
    outcome.textContent = status === 'accepted' ? 'Accepted.' : 'Rejected.';
  };
  const buttons = h(
    'div',
    { class: 'row' },
    actionButton('Accept', decide('accepted', 'Accept this dispute? This is final. The score itself does not change.', 'Accept')),
    actionButton('Reject', decide('rejected', 'Reject this dispute? This is final.', 'Reject')),
  );
  return h(
    'article',
    { class: 'turn' },
    h('header', {}, h('div', {}, h('small', {}, `${d.role}, ${d.difficulty}, ${d.topic}, ${formatDate(d.createdAt)}`), h('h3', {}, d.question)), h('strong', { class: 'points' }, score(d.finalScore), h('small', {}, '/10'))),
    penalties(d) && h('p', { class: 'note' }, penalties(d)),
    h('h4', {}, 'Why the student disagrees'),
    h('p', { class: 'said' }, d.reason),
    h('h4', {}, 'Their answer'),
    h('p', { class: 'said' }, d.answer ?? 'No answer: skipped, or the time ran out.'),
    d.feedback && h('details', {}, h('summary', {}, 'The AI’s feedback'), feedbackView(d.feedback)),
    d.status === 'open' && buttons,
  );
}

async function disputes() {
  const box = h('div');
  const load = async (status) =>
    box.replaceChildren(await pagedList((cursor) => api('GET', `/admin/disputes?limit=10&status=${status}${cursor}`), disputeView, 'No disputes here.'));
  const error = h('p', { class: 'error', role: 'alert' });
  const status = h('select', { onchange: () => load(status.value).catch((err) => (error.textContent = err.message)) }, ['open', 'accepted', 'rejected'].map((s) => h('option', { value: s }, s[0].toUpperCase() + s.slice(1))));
  await load('open');
  return h('div', {}, field('Show', status), error, box);
}

function questions() {
  const added = h('p', { role: 'status' });
  return form(
    'Add question',
    [
      field('Role', h('input', { name: 'role', required: true, maxlength: 100, list: 'roles' })),
      h('datalist', { id: 'roles' }, ROLE_NAMES.map((name) => h('option', { value: name }))),
      field('Difficulty', h('select', { name: 'difficulty' }, ['easy', 'medium', 'hard'].map((d) => h('option', {}, d)))),
      field('Topic', h('input', { name: 'topic', required: true, maxlength: 100 })),
      field('Question', h('textarea', { name: 'text', required: true, rows: 4, maxlength: 2000 }), 'Every student can find it in search, so it must not be about one person.'),
      field('Hint', h('input', { name: 'hint', required: true, maxlength: 120 }), 'Shown when a student asks for one. It costs them a point.'),
      added,
    ],
    async (values, element) => {
      added.textContent = '';
      await api('POST', '/admin/questions', values);
      element.reset();
      added.textContent = 'Added. It can be asked from now on.';
    },
  );
}

const users = () =>
  pagedList(
    (cursor) => api('GET', `/admin/users?limit=50${cursor}`),
    (u) => h('div', { class: 'item' }, h('span', {}, h('b', {}, u.email), h('small', {}, `Joined ${formatDate(u.createdAt)}${u.role === 'admin' ? ' · Admin' : ''}`))),
    'No users.',
  );

const TABS = [['disputes', 'Disputes', disputes], ['questions', 'Add a question', questions], ['users', 'Users', users]];

export async function admin() {
  const wanted = new URLSearchParams(location.search).get('tab');
  const [current, , show] = TABS.find(([key]) => key === wanted) ?? TABS[0];
  return h(
    'section',
    {},
    heading('Admin'),
    h('nav', { class: 'tabs', 'aria-label': 'Admin' }, TABS.map(([key, title]) => h('a', { href: `/admin?tab=${key}`, 'aria-current': key === current && 'page' }, title))),
    await show(),
  );
}
