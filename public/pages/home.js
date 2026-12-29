import { api } from '../api.js';
import { formatDate, h, heading, pagedList, score } from '../dom.js';

export const STATUS = {
  preparing: 'Getting ready', in_progress: 'In progress', abandoned: 'Paused', completed: 'Finished',
  failed: 'Stopped by a problem on our side', expired: 'Ran out of time', discarded: 'Discarded',
};
const UNFINISHED = ['preparing', 'in_progress', 'abandoned'];

const bubble = (who, text) => h('div', { class: `bubble ${who}` }, h('b', {}, who === 'student' ? 'You' : 'Interviewer'), h('p', {}, text));

export const landing = () =>
  h(
    'div',
    { class: 'landing' },
    h(
      'section',
      { class: 'hero' },
      h(
        'div',
        {},
        h('h1', {}, 'Practise the interview before the interview'),
        h('p', {}, 'An AI interviewer asks you real technical questions, follows up on what you say, and scores every answer with its reasons.'),
        h('p', { class: 'row' }, h('a', { class: 'button light', href: '/signup' }, 'Start practising'), h('a', { class: 'button ghost', href: '/login' }, 'Log in')),
      ),
      h(
        'figure',
        { class: 'sample' },
        h('div', { class: 'sample-top' }, h('span', {}, 'Question 2 of 5'), h('span', { class: 'clock' }, '1:42')),
        bubble('interviewer', 'A page that lists orders has become slow. How do you find out why?'),
        bubble('student', 'I would run EXPLAIN ANALYZE on the query first. If it reads the whole table, I would add an index on the columns it filters by.'),
        bubble('interviewer', 'What does that index cost you?'),
        h('div', { class: 'verdict' }, h('strong', {}, '7', h('small', {}, '/10')), h('p', {}, 'You measured before changing anything. Say next how you would check that it worked.')),
        h('figcaption', {}, 'Example of an interview'),
      ),
    ),
    h(
      'section',
      { class: 'facts' },
      h('h2', {}, 'How it works'),
      h(
        'dl',
        {},
        [
          ['5 questions', 'For your role and level, from backend to data science. Each may get up to 2 follow-ups.'],
          ['3 minutes each', 'The clock stops while the interviewer reads. One hint per question costs 1 point.'],
          ['A full report', 'A score for each answer, what was good, what was missing and what to study.'],
          ['Your progress', 'See your scores over time and your weakest topics. If a score seems wrong, dispute it.'],
        ].map(([term, text]) => h('div', {}, h('dt', {}, term), h('dd', {}, text))),
      ),
    ),
  );

export const interviewRow = (i) =>
  h(
    'a',
    { class: 'item', href: UNFINISHED.includes(i.status) ? '/interview' : `/interviews/${i.id}` },
    h('span', {}, h('b', {}, i.role), h('small', {}, `${i.difficulty} · ${formatDate(i.createdAt)} · ${STATUS[i.status]}`)),
    i.overallScore !== null && h('strong', { class: 'points' }, score(i.overallScore), h('small', {}, '/10')),
  );

export async function home({ user }) {
  const left = user.remainingToday.interviews;
  let unfinished = false;
  const list = await pagedList(
    (cursor) => api('GET', `/interviews?limit=10${cursor}`),
    (i) => {
      unfinished ||= UNFINISHED.includes(i.status);
      return interviewRow(i);
    },
    'No interviews yet. Your reports will appear here.',
  );
  return h(
    'div',
    {},
    h(
      'section',
      { class: 'lead' },
      heading(
        unfinished ? 'Your interview is waiting' : left ? 'Ready for an interview?' : 'That was your last one today',
        unfinished ? 'Go on where you stopped, or discard it.' : left ? `You have ${left} left today. One takes up to 45 minutes.` : 'You get new interviews at midnight, Indian time.',
      ),
      (unfinished || left > 0) && h('a', { class: 'button light', href: '/interview' }, unfinished ? 'Continue' : 'Start an interview'),
    ),
    h('section', {}, h('h2', {}, 'Your interviews'), list),
  );
}
