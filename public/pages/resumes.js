import { api } from '../api.js';
import { actionButton, ask, field, form, formatDate, h, heading, pagedList } from '../dom.js';
import { ROLE_NAMES } from '../roles.js';

const STATUS = {
  uploaded: 'Waiting', scanning: 'Checking for viruses', extracting: 'Reading the text', analyzing: 'Scoring', done: 'Scored',
  rejected: 'Refused: the file did not pass the virus check', unreadable: 'We could not read any text in this file. A scanned image does not work',
  failed: 'Something went wrong on our side. This upload does not count towards today’s limit',
};
const WORKING = ['uploaded', 'scanning', 'extracting', 'analyzing'];

export async function resumes({ user, go }) {
  const list = await pagedList(
    (cursor) => api('GET', `/resumes?limit=10${cursor}`),
    (r) => h('a', { class: 'item', href: `/resumes/${r.id}` }, h('span', {}, h('b', {}, r.scoredRole ?? r.targetRole ?? 'Resume'), h('small', {}, `${formatDate(r.createdAt)} · ${STATUS[r.status]}`)), r.score !== null && h('strong', { class: 'points' }, r.score, h('small', {}, '/100'))),
    'No resumes yet.',
  );
  const left = user.remainingToday.resumes;
  const upload = !user.uploadsEnabled
    ? h('p', { class: 'note' }, 'Uploads are turned off on this server.')
    : !left
      ? h('p', { class: 'note' }, 'You have used all of today’s uploads.')
      : form(
          'Upload and score',
          [
            field('PDF file', h('input', { name: 'file', type: 'file', accept: 'application/pdf', required: true }), 'Up to 5 MB and 10 pages.'),
            field('Role', h('input', { name: 'targetRole', maxlength: 100, list: 'roles', value: user.targetRole ?? '' }), 'Leave it empty to be scored for the role that fits best.'),
            h('datalist', { id: 'roles' }, ROLE_NAMES.map((name) => h('option', { value: name }))),
            h('p', { class: 'note' }, 'The text goes to Google Gemini. Use a made-up resume, not one with real personal details.'),
          ],
          async (_, element) => {
            const data = new FormData(element);
            if (!data.get('targetRole').trim()) data.delete('targetRole');
            const { id } = await api('POST', '/resumes', data);
            await go(`/resumes/${id}`);
          },
        );
  return h('section', {}, heading('Resumes', user.uploadsEnabled && `You can upload ${left} more today.`), upload, h('h2', {}, 'Your resumes'), list);
}

const chips = (title, items) => items?.length > 0 && [h('h2', {}, title), h('ul', { class: 'chips' }, items.map((i) => h('li', {}, i)))];

function details(r) {
  return [
    heading(r.score === null ? STATUS[r.status] : `Your resume scores ${r.score} out of 100`, r.scoredRole && `Measured for: ${r.scoredRole}`),
    r.note && h('p', { class: 'note' }, r.note),
    r.breakdown && h('ul', { class: 'bars' }, r.breakdown.map((b) => {
      const bar = h('span', { class: 'bar' });
      bar.style.width = `${(100 * b.points) / b.max}%`;
      return h('li', {}, h('span', {}, b.label, h('small', {}, b.reason)), h('span', { class: 'track' }, bar), h('b', {}, `${b.points}/${b.max}`));
    })),
    r.issues?.length > 0 && [h('h2', {}, 'What to fix'), h('ul', {}, r.issues.map((i) => h('li', {}, i)))],
    chips('Skills we found', r.skills),
    chips('Gaps to work on', r.gaps),
    chips('Roles that fit', r.suggestedRoles),
    r.downloadUrl && h('p', {}, h('a', { href: r.downloadUrl }, 'Download the file'), ` (deleted on ${formatDate(r.fileDeletedOn)})`),
  ];
}

export async function resume({ id, signal, go }) {
  const content = h('div');
  const remove = async () => {
    if (!(await ask('Delete this resume and its score? This cannot be undone.', 'Delete it'))) return;
    await api('DELETE', `/resumes/${id}`);
    await go('/resumes', true);
  };
  const show = (r) => {
    content.replaceChildren(h('div', {}, details(r)));
    if (WORKING.includes(r.status)) setTimeout(poll, 2000);
  };
  const poll = async () => {
    if (signal.aborted) return;
    const next = await api('GET', `/resumes/${id}`).catch(() => undefined);
    if (signal.aborted) return;
    if (next) show(next);
    else setTimeout(poll, 4000);
  };
  show(await api('GET', `/resumes/${id}`));
  return h('section', {}, content, h('p', { class: 'end' }, actionButton('Delete this resume', remove, { class: 'link' })));
}
