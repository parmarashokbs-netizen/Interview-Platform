import { api, rememberLogin } from '../api.js';
import { actionButton, field, form, h, heading } from '../dom.js';

const PASSWORD_RULE = '10 characters or more.';
const PRIVACY =
  'Your answers are sent to Google Gemini to be scored. On its free plan, Google may use them to improve its products. Do not enter real personal details.';

const emailInput = (value) => h('input', { name: 'email', type: 'email', required: true, autocomplete: 'email', maxlength: 254, value });
const newPassword = (name) =>
  h('input', { name, type: 'password', required: true, minlength: 10, maxlength: 72, autocomplete: 'new-password' });

const card = (...children) => h('section', { class: 'narrow' }, children);

const checkInbox = (email, text, resend) =>
  card(
    heading('Check your email', `${text} It can take a minute or two. If you do not see it, look in your spam folder.`),
    h('p', {}, 'Sent to ', h('strong', {}, email)),
    actionButton('Send it again', resend),
  );

const resendVerification = (email) => () => api('POST', '/auth/resend-verification', { email });

export function login({ go }) {
  const help = h('div');
  return card(
    heading('Log in'),
    form(
      'Log in',
      [field('Email', emailInput()), field('Password', h('input', { name: 'password', type: 'password', required: true, autocomplete: 'current-password', maxlength: 200 })), help],
      async (values) => {
        help.replaceChildren();
        try {
          rememberLogin((await api('POST', '/auth/login', values)).accessToken);
        } catch (err) {
          if (err.code === 'EMAIL_NOT_VERIFIED') help.append(actionButton('Send the email again', resendVerification(values.email)));
          throw err;
        }
        await go('/login', true); // now logged in, so this goes on to the page they wanted
      },
    ),
    h('p', {}, h('a', { href: '/forgot-password' }, 'Forgot your password?')),
    h('p', {}, 'New here? ', h('a', { href: '/signup' }, 'Create an account')),
  );
}

export function signup() {
  const page = card(
    heading('Create your account', 'Free. You get 2 practice interviews a day.'),
    form(
      'Sign up',
      [field('Email', emailInput(), 'We send a link to this address to check that it is yours.'), field('Password', newPassword('password'), PASSWORD_RULE), h('p', { class: 'note' }, PRIVACY)],
      async (values) => {
        await api('POST', '/auth/register', values);
        page.replaceWith(checkInbox(values.email, 'We sent you a link. Open it to finish signing up.', resendVerification(values.email)));
      },
    ),
    h('p', {}, 'Already have an account? ', h('a', { href: '/login' }, 'Log in')),
  );
  return page;
}

/** The email puts the token after "#", so it never reaches a server log. */
const tokenFromLink = () => new URLSearchParams(location.hash.slice(1)).get('token');

const badLink = (text, href, action) =>
  card(heading('This link is not complete', text), h('a', { class: 'button primary', href }, action));

export function verifyEmail() {
  const token = tokenFromLink();
  if (!token) return badLink('Open the link from your email again, or copy all of it.', '/login', 'Log in');
  // A button, because some mail programs open links by themselves and would use the token up.
  const page = card(
    heading('Verify your email', 'One press and your account is ready.'),
    form('Verify my email', [], async () => {
      await api('POST', '/auth/verify-email', { token });
      history.replaceState(null, '', '/verify-email');
      page.replaceWith(card(heading('Your email is verified', 'You can log in now.'), h('a', { class: 'button primary', href: '/login' }, 'Log in')));
    }),
    h('p', {}, 'Link too old? ', h('a', { href: '/login' }, 'Log in'), ' and we offer you a new one.'),
  );
  return page;
}

export function forgotPassword({ user }) {
  const page = card(
    heading('Reset your password', 'We send you a link to choose a new one.'),
    form('Send the link', [field('Email', emailInput(user?.email))], async ({ email }) => {
      const sendLink = () => api('POST', '/auth/forgot-password', { email });
      await sendLink();
      page.replaceWith(checkInbox(email, 'If this address has an account, a link is on its way. It works for 1 hour.', sendLink));
    }),
    h('p', {}, h('a', { href: '/login' }, 'Back to log in')),
  );
  return page;
}

export function resetPassword({ signedOut }) {
  const token = tokenFromLink();
  if (!token) return badLink('Open the link from your email again, or ask for a new one.', '/forgot-password', 'Get a new link');
  return card(
    heading('Choose a new password', 'This logs you out on every device.'),
    form('Save my new password', [field('New password', newPassword('newPassword'), PASSWORD_RULE)], async ({ newPassword }) => {
      await api('POST', '/auth/reset-password', { token, newPassword });
      await signedOut('/login');
    }),
    h('p', {}, h('a', { href: '/forgot-password' }, 'Get a new link')),
  );
}
