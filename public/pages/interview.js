import { api } from '../api.js';
import { actionButton, ask, errorBox, field, form, h, heading, run } from '../dom.js';
import { ROLE_NAMES } from '../roles.js';

const POLL_MS = 2000;
const LATE_SECONDS = 30; // the server still accepts an answer this long after the time, with a penalty
const FAILED = 'I had trouble with that';

const clockText = (ms) => {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

const bubble = (m) =>
  h('div', { class: `bubble ${m.sender}` }, h('b', {}, m.sender === 'student' ? 'You' : 'Interviewer'), h('p', {}, m.text));

async function startForm({ user, load }) {
  const left = user.remainingToday.interviews;
  if (user.deletionDate) return h('section', { class: 'narrow' }, heading('Your account is being deleted', 'Keep your account to start an interview.'), h('a', { class: 'button primary', href: '/account' }, 'Go to my account'));
  if (!left) return h('section', { class: 'narrow' }, heading('No interviews left today', 'You get new ones at midnight, Indian time.'), h('a', { href: '/' }, 'See my reports'));

  const resumes = (await api('GET', '/resumes?limit=50')).items.filter((r) => r.status === 'done');
  const level = (value, text, checked) =>
    h('label', {}, h('input', { type: 'radio', name: 'difficulty', value, checked }), h('span', {}, text));
  return h(
    'section',
    { class: 'narrow' },
    heading('Start an interview', '5 questions, each with up to 2 follow-ups. You have 3 minutes for each one.'),
    form(
      'Start',
      [
        field('Role', h('input', { name: 'role', required: true, maxlength: 100, list: 'roles', value: user.targetRole ?? '', autocomplete: 'off' }), 'Choose from the list, or type your own.'),
        h('datalist', { id: 'roles' }, ROLE_NAMES.map((name) => h('option', { value: name }))),
        h('fieldset', { class: 'choice' }, h('legend', {}, 'Difficulty'), level('easy', 'Easy'), level('medium', 'Medium', true), level('hard', 'Hard')),
        resumes.length > 0 &&
          field(
            'Resume',
            h('select', { name: 'resumeId' }, h('option', { value: '' }, 'Do not use a resume'), resumes.map((r) => h('option', { value: r.id }, `${r.scoredRole}, score ${r.score}`))),
            'Up to 2 questions will be about gaps in it.',
          ),
        h('p', { class: 'note' }, 'Answers go to Google Gemini to be scored. Do not type real personal details.'),
      ],
      async ({ resumeId, ...values }) => {
        try {
          await api('POST', '/interviews', { ...values, ...(resumeId && { resumeId }) });
        } catch (err) {
          if (err.code !== 'ACTIVE_SESSION_EXISTS') throw err; // started in another tab: show that one
        }
        await load();
      },
    ),
  );
}

/** Shows the interview that is running, and follows it by asking the server for its state. */
export async function interview({ user, signal, go }) {
  const page = h('div');
  let shown; // the last state the server sent
  let timer;
  let ticker;
  let unsent; // a message that may not have arrived: sent again with the same ID, it counts once
  const drafts = { text: '', turnId: undefined };

  const stop = () => {
    clearTimeout(timer);
    clearInterval(ticker);
  };
  signal.addEventListener('abort', stop);

  const pollIn = (ms) => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        await load();
      } catch (err) {
        if (signal.aborted) return;
        page.querySelector('.state')?.replaceChildren(`${err.message} Trying again…`);
        pollIn(POLL_MS * 2);
      }
    }, ms);
  };

  async function load() {
    const active = await api('GET', '/interviews/active');
    if (signal.aborted) return;
    if (!active && shown) {
      await go(`/interviews/${shown.id}`, true);
      return;
    }
    await show(active);
  }

  async function send(text, isDraft) {
    const { id, turn } = shown;
    if (unsent?.text !== text || unsent.turnId !== turn.id) unsent = { text, turnId: turn.id, clientMessageId: crypto.randomUUID() };
    try {
      await api('POST', `/interviews/${id}/turns/${turn.id}/messages`, { clientMessageId: unsent.clientMessageId, text });
    } catch (err) {
      // The interview has moved on, for example because the time ran out: show where it is now.
      if (err.status !== 409) throw err;
      await load();
      if (page.querySelector('textarea')) page.querySelector('.error').replaceChildren(err.message);
      return;
    }
    if (isDraft) drafts.sent = text;
    if (isDraft) drafts.text = '';
    unsent = undefined;
    await load();
  }

  async function discard() {
    if (!(await ask('Discard this interview? You will not get a report, and it still counts as one of today’s interviews.', 'Discard it'))) return;
    try {
      await api('POST', `/interviews/${shown.id}/discard`);
    } catch (err) {
      if (err.code !== 'SESSION_ENDED') throw err; // it finished while we asked
    }
    await go('/', true);
  }

  function question({ turn, totalQuestions, role, difficulty }) {
    const waiting = turn.status === 'evaluating';
    if (drafts.turnId !== turn.id) Object.assign(drafts, { turnId: turn.id, text: '', sent: undefined });
    // Our side failed, so the student should not have to type the answer again.
    if (!waiting && drafts.sent && !drafts.text && turn.messages.at(-1)?.text.startsWith(FAILED)) drafts.text = drafts.sent;

    const clock = h('span', { class: 'clock', role: 'timer' }, clockText(turn.remainingMs));
    const state = h('p', { class: 'state', role: 'status' }, waiting ? 'The interviewer is reading. Your clock has stopped.' : '');
    const error = errorBox();
    const answer = h('textarea', { name: 'text', rows: 7, maxlength: 4000, required: true, disabled: waiting, value: drafts.text, oninput: () => (drafts.text = answer.value) });
    const button = h('button', { class: 'primary', disabled: waiting }, 'Send answer');
    const quick = (label, text) =>
      h('button', { type: 'button', disabled: waiting, onclick: (e) => run(e.currentTarget, error, () => send(text)) }, label);

    if (!waiting) {
      const end = performance.now() + turn.remainingMs;
      const tick = () => {
        const left = end - performance.now();
        clock.textContent = clockText(Math.max(0, left));
        clock.classList.toggle('low', left < 30_000);
        const message = left <= 0 ? `Time is up. Send your answer now: it loses 20% of its points, and after ${LATE_SECONDS} seconds it does not count.` : '';
        if (state.textContent !== message) state.textContent = message;
      };
      tick();
      ticker = setInterval(tick, 250);
      pollIn(turn.remainingMs + (LATE_SECONDS + 1) * 1000); // the server has moved on by then
    }

    return h(
      'section',
      { class: 'room' },
      h('div', { class: 'room-top' }, h('span', {}, `Question ${turn.questionNumber} of ${totalQuestions}${turn.isFollowUp ? ', follow-up' : ''}`), h('span', {}, `${role}, ${difficulty}`), clock),
      h('progress', { max: totalQuestions, value: turn.questionNumber - 1, 'aria-label': 'Questions finished' }),
      turn.messages.filter((m, i) => i === 0 && m.sender === 'interviewer').map((m) => h('p', { class: 'opening' }, m.text)),
      h('h1', {}, turn.text),
      h('div', { class: 'talk' }, turn.messages.slice(turn.messages[0]?.sender === 'interviewer' ? 1 : 0).map(bubble)),
      h(
        'form',
        {
          onsubmit: (event) => {
            event.preventDefault();
            run(button, error, () => send(answer.value.trim(), true));
          },
        },
        field('Your answer', answer, 'You can also ask the interviewer to explain the question.'),
        state,
        error,
        h('div', { class: 'row' }, button, turn.hintsLeft > 0 && quick('Get a hint (−1 point)', 'Can I have a hint?'), quick('Skip', 'I want to skip this question.')),
      ),
      h('p', { class: 'end' }, actionButton('Discard interview', discard, { class: 'link' })),
    );
  }

  async function show(state) {
    const previous = shown;
    // Nothing changed: leave the page alone, so a screen reader does not start again.
    if (state?.turn?.status === 'evaluating' && previous?.turn?.status === 'evaluating' && previous.turn.id === state.turn.id) {
      pollIn(POLL_MS);
      return;
    }
    stop();
    shown = state;
    let content;
    if (!state) content = await startForm({ user, load });
    else if (state.status === 'abandoned') {
      content = h(
        'section',
        { class: 'narrow' },
        heading('Your interview is paused', 'You were away, so the clock stopped. The question you were on scores 0, and you go on with the next one.'),
        h('div', { class: 'row' }, actionButton('Continue', async () => show(await api('POST', `/interviews/${state.id}/continue`)), { class: 'primary' }), actionButton('Discard', discard)),
      );
    } else if (state.turn) content = question(state);
    else {
      content = h('section', { class: 'narrow' }, heading('Choosing your questions', 'This takes a few seconds.'), h('p', { class: 'state wait', role: 'status' }), h('p', {}, actionButton('Cancel', discard, { class: 'link' })));
    }
    if (signal.aborted) return;
    page.replaceChildren(content);
    if (state && state.status !== 'abandoned' && state.turn?.status !== 'active') pollIn(POLL_MS);
    if (state?.turn?.status === 'active') {
      if (previous?.turn && previous.turn.id !== state.turn.id) scrollTo(0, 0);
      page.querySelector('textarea').focus({ preventScroll: true });
    }
  }

  // Phones stop timers in the background, so look again when the student comes back.
  document.addEventListener('visibilitychange', () => !document.hidden && shown && shown.status !== 'abandoned' && pollIn(0), { signal });

  await load();
  return page;
}
