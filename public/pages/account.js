import { api } from '../api.js';
import { actionButton, field, form, formatDate, h, heading } from '../dom.js';
import { ROLE_NAMES } from '../roles.js';

export function account({ user, go, signedOut }) {
  const saved = h('span', { role: 'status' });
  const logOut = (path) => async () => {
    await api('POST', path);
    await signedOut();
  };
  return h(
    'section',
    { class: 'narrow' },
    heading('Your account', user.email),
    form(
      'Save',
      [
        field('Target role', h('input', { name: 'targetRole', required: true, maxlength: 100, list: 'roles', value: user.targetRole ?? '' }), 'Filled in for you when you start an interview.'),
        h('datalist', { id: 'roles' }, ROLE_NAMES.map((name) => h('option', { value: name }))),
        saved,
      ],
      async (values) => {
        saved.textContent = '';
        await api('PATCH', '/me', values);
        saved.textContent = 'Saved.';
      },
    ),
    h('h2', {}, 'Password and logins'),
    h('p', {}, h('a', { href: '/forgot-password' }, 'Change my password')),
    h('div', { class: 'row' }, actionButton('Log out', logOut('/auth/logout')), actionButton('Log out everywhere', logOut('/auth/logout-all'))),
    h('h2', {}, 'Delete my account'),
    user.deletionDate
      ? [
          h('p', {}, `Everything will be deleted for good on ${formatDate(user.deletionDate)}.`),
          actionButton('Keep my account', async () => {
            await api('POST', '/me/deletion/cancel');
            await go('/account', true);
          }, { class: 'primary' }),
        ]
      : h(
          'details',
          {},
          h('summary', {}, 'I want to delete my account'),
          h('p', {}, 'This removes your interviews, reports and resumes for good after 7 days. Until then you can log in and keep your account.'),
          form('Delete my account', [field('Your password', h('input', { name: 'password', type: 'password', required: true, autocomplete: 'current-password' }))], async (values) => {
            await api('DELETE', '/me', values);
            await signedOut();
          }),
        ),
  );
}
