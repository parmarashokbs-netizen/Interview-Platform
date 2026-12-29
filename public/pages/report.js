import { api } from '../api.js';
import { field, form, formatDate, h, heading, score } from '../dom.js';
import { STATUS } from './home.js';

const ENDED = {
  failed: 'We could not finish this interview. It does not count towards today’s limit.',
  expired: 'It was paused for more than 24 hours, so it ended without a report.',
  discarded: 'You discarded this interview, so it has no report.',
};
const NOT_ANSWERED = {
  skipped: 'You skipped this question.',
  timed_out: 'Time ran out on this question.',
  evaluation_failed: 'We could not score this answer, so it does not count.',
};
const DISPUTE = {
  open: 'You disputed this score. An admin will look at it.',
  accepted: 'An admin agreed with your dispute.',
  rejected: 'An admin looked at your dispute and kept the score.',
};

export function penalties({ rawScore, hintPenalty, latePenaltyPct }) {
  if (!rawScore || (!hintPenalty && !latePenaltyPct)) return null;
  return [`${rawScore} for the answer`, hintPenalty > 0 && `−${hintPenalty} for the hint`, latePenaltyPct > 0 && `−${latePenaltyPct}% for being late`].filter(Boolean).join(', ');
}

export const feedbackView = (f) =>
  f && [
    f.strengths.length > 0 && [h('h4', {}, 'What was good'), h('ul', {}, f.strengths.map((s) => h('li', {}, s)))],
    f.gaps.length > 0 && [h('h4', {}, 'What was missing'), h('ul', {}, f.gaps.map((s) => h('li', {}, s)))],
    h('h4', {}, 'Advice'),
    h('p', {}, f.advice),
  ];

function disputeForm(interviewId, turnId) {
  const box = h(
    'details',
    {},
    h('summary', {}, 'I think this score is wrong'),
    form('Send', [field('Why?', h('textarea', { name: 'reason', rows: 3, maxlength: 1000, required: true }))], async (values) => {
      const { status } = await api('POST', `/interviews/${interviewId}/turns/${turnId}/dispute`, values);
      box.replaceWith(h('p', { class: 'note', role: 'status' }, DISPUTE[status]));
    }),
  );
  return box;
}

const turnView = (interviewId) => (t) =>
  h(
    'article',
    { class: `turn${t.followUpNumber ? ' follow-up' : ''}`, id: `turn-${t.id}` },
    h(
      'header',
      {},
      h('div', {}, h('small', {}, t.followUpNumber ? `Follow-up, ${t.topic}` : `Question ${t.questionNumber}, ${t.topic}`), h('h3', {}, t.text)),
      h('strong', { class: 'points' }, score(t.finalScore), t.finalScore !== null && h('small', {}, '/10')),
    ),
    penalties(t) && h('p', { class: 'note' }, penalties(t)),
    NOT_ANSWERED[t.status] && h('p', { class: 'note' }, NOT_ANSWERED[t.status]),
    feedbackView(t.feedback),
    t.messages.length > 0 &&
      h('details', {}, h('summary', {}, 'What was said'), t.messages.map((m) => h('div', { class: `bubble ${m.sender}` }, h('b', {}, m.sender === 'student' ? 'You' : 'Interviewer'), h('p', {}, m.text)))),
    t.finalScore !== null && (t.disputeStatus ? h('p', { class: 'note' }, DISPUTE[t.disputeStatus]) : disputeForm(interviewId, t.id)),
  );

function reportView(i) {
  const facts = `${i.role}, ${i.difficulty}, ${formatDate(i.endedAt)}`;
  return h(
    'div',
    { class: 'report' },
    h(
      'section',
      { class: 'lead' },
      h('div', {}, h('h1', {}, i.overallScore === null ? 'This interview has no score' : `You scored ${score(i.overallScore)} out of 10`), h('p', {}, facts)),
    ),
    h(
      'section',
      {},
      i.overallScore === null && h('p', {}, 'We could not score any of your answers. This interview does not count towards today’s limit.'),
      i.report.summary && h('p', { class: 'summary' }, i.report.summary),
      i.report.advice.length > 0 && [h('h2', {}, 'What to work on'), h('ul', {}, i.report.advice.map((a) => h('li', {}, a)))],
      h('h2', {}, 'Your answers'),
      i.turns.map(turnView(i.id)),
    ),
  );
}

export async function report({ id, signal, go }) {
  const path = `/interviews/${id}`;
  const first = await api('GET', path);
  if (first.report) return reportView(first);
  if (['preparing', 'in_progress', 'abandoned'].includes(first.status)) {
    go('/interview', true);
    return h('div');
  }
  if (first.status !== 'completed') return h('section', { class: 'narrow' }, heading(STATUS[first.status], ENDED[first.status]), h('a', { class: 'button primary', href: '/' }, 'Go to the home page'));

  const page = h('div', {}, h('section', { class: 'narrow' }, heading('Writing your report', 'You have finished the interview. This takes a few seconds.'), h('p', { class: 'wait', role: 'status' })));
  const poll = async () => {
    if (signal.aborted) return;
    const next = await api('GET', path).catch(() => undefined); // just try again
    if (signal.aborted) return;
    if (next?.report) page.replaceChildren(reportView(next));
    else setTimeout(poll, 2000);
  };
  setTimeout(poll, 1500);
  return page;
}
