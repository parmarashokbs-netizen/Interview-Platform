import { api } from '../api.js';
import { field, form, formatDate, h, heading, pagedList, score } from '../dom.js';
import { ROLE_NAMES } from '../roles.js';

const questionRow = (q) =>
  h('div', { class: 'item' }, h('span', {}, h('small', {}, `${q.role}, ${q.difficulty}, ${q.topic}`), h('b', {}, q.text), h('small', {}, q.practised ? `Asked ${q.timesSeen === 1 ? 'once' : `${q.timesSeen} times`}` : 'Not asked yet')), q.bestScore !== null && h('strong', { class: 'points' }, score(q.bestScore), h('small', {}, '/10')));

const answerRow = (a) =>
  h('a', { class: 'item', href: `/interviews/${a.interviewId}` }, h('span', {}, h('small', {}, `${a.topic}, ${formatDate(a.answeredAt)}`), h('b', {}, a.question), h('span', { class: 'quote' }, a.answer)), a.finalScore !== null && h('strong', { class: 'points' }, score(a.finalScore), h('small', {}, '/10')));

export function search() {
  const results = h('div', { 'aria-live': 'polite' });
  const role = field('Role', h('select', { name: 'role' }, h('option', { value: '' }, 'Every role'), ROLE_NAMES.map((name) => h('option', {}, name))));
  const where = h(
    'select',
    { name: 'where', onchange: () => (role.hidden = where.value === 'my-answers') },
    h('option', { value: 'questions' }, 'All questions'),
    h('option', { value: 'my-answers' }, 'My own answers'),
  );
  return h(
    'section',
    {},
    heading('Search', 'Look up questions to practise, or something you once answered. It is closed while you are in an interview.'),
    h('div', { class: 'search' }, form(
      'Search',
      [field('Words', h('input', { name: 'q', type: 'search', required: true, minlength: 2, maxlength: 200, placeholder: 'database index' })), field('Look in', where), role],
      async (values) => {
        const query = new URLSearchParams({ q: values.q, limit: 20 });
        const mine = values.where === 'my-answers';
        if (!mine && values.role) query.set('role', values.role);
        results.replaceChildren();
        results.append(await pagedList((cursor) => api('GET', `/search/${values.where}?${query}${cursor}`), mine ? answerRow : questionRow, 'Nothing found. Try fewer or other words.'));
      },
    )),
    results,
  );
}
