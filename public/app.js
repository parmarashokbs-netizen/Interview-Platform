import { api, forgetLogin, mayBeSignedIn } from './api.js';
import { h, heading } from './dom.js';
import { account } from './pages/account.js';
import { admin } from './pages/admin.js';
import * as auth from './pages/auth.js';
import { home, landing } from './pages/home.js';
import { interview } from './pages/interview.js';
import { progress } from './pages/progress.js';
import { report } from './pages/report.js';
import { resume, resumes } from './pages/resumes.js';
import { search } from './pages/search.js';

// [address, title, page, who may see it]. "any" pages work with and without a login.
const ROUTES = [
  ['/', 'Home', home, 'user'],
  ['/login', 'Log in', auth.login, 'guest'],
  ['/signup', 'Sign up', auth.signup, 'guest'],
  ['/verify-email', 'Verify your email', auth.verifyEmail, 'any'],
  ['/forgot-password', 'Reset your password', auth.forgotPassword, 'any'],
  ['/reset-password', 'Choose a new password', auth.resetPassword, 'any'],
  ['/interview', 'Interview', interview, 'user'],
  ['/interviews/:id', 'Report', report, 'user'],
  ['/progress', 'Progress', progress, 'user'],
  ['/search', 'Search', search, 'user'],
  ['/resumes', 'Resumes', resumes, 'user'],
  ['/resumes/:id', 'Resume score', resume, 'user'],
  ['/account', 'Account', account, 'user'],
  ['/admin', 'Admin', admin, 'admin'],
];

const main = document.querySelector('#main');
let user = null;
let leave = new AbortController();
let afterLogin = '/';

function findRoute(path) {
  for (const [address, title, page, access] of ROUTES) {
    const match = path.match(new RegExp(`^${address.replace(':id', '([\\w-]+)')}/?$`));
    if (match) return { title, page, access, id: match[1] };
  }
  return undefined;
}

const loadUser = async () => (user = await api('GET', '/me'));

function drawFrame() {
  const link = (href, text) =>
    h('a', { href, 'aria-current': location.pathname === href && 'page' }, text);
  const links = user
    ? [
        link('/interview', 'Interview'), link('/progress', 'Progress'), link('/search', 'Search'),
        user.uploadsEnabled && link('/resumes', 'Resumes'), user.role === 'admin' && link('/admin', 'Admin'), link('/account', 'Account'),
      ]
    : [link('/login', 'Log in'), link('/signup', 'Sign up')];
  document.querySelector('#top').replaceChildren(
    h('a', { href: '/', class: 'brand' }, 'AI Interview'),
    h('nav', { 'aria-label': 'Main' }, links),
  );
  document.querySelector('#banner').replaceChildren(
    ...(user?.deletionDate
      ? [h('p', {}, `Your account will be deleted on ${new Date(user.deletionDate).toLocaleDateString()}. `, h('a', { href: '/account' }, 'Keep my account'))]
      : []),
  );
}

async function render() {
  leave.abort();
  leave = new AbortController();
  const { signal } = leave;
  const route = findRoute(location.pathname);
  let title = route?.title ?? 'Page not found';
  let content;
  try {
    // Loaded for each page, because today's limits change while the site is used.
    if (mayBeSignedIn() && route?.access !== 'any') await loadUser();
    if (signal.aborted) return;
    const context = { user, signal, go, loadUser, drawFrame, signedOut, id: route?.id };

    if (!route || (route.access === 'admin' && user && user.role !== 'admin')) {
      title = 'Page not found';
      content = h('section', { class: 'narrow' }, heading(title, 'This address does not exist.'), h('a', { href: '/' }, 'Go to the home page'));
    } else if (!user && location.pathname === '/') {
      title = 'Practise technical interviews';
      content = landing();
    } else if (!user && ['user', 'admin'].includes(route.access)) {
      afterLogin = location.pathname + location.search;
      return go('/login', true);
    } else if (user && route.access === 'guest') {
      const next = afterLogin;
      afterLogin = '/';
      return go(next, true);
    } else {
      content = await route.page(context);
    }
  } catch (err) {
    if (signal.aborted) return; // the student has already gone to another page
    title = 'Something went wrong';
    content = h('section', { class: 'narrow' }, heading(title, err.message), h('button', { class: 'primary', onclick: render }, 'Try again'));
  }
  if (signal.aborted) return;
  document.title = `${title} · AI Interview`;
  drawFrame();
  main.replaceChildren(content);
  scrollTo(0, 0);
  main.focus({ preventScroll: true }); // so screen readers notice the new page
}

function go(path, replace = false) {
  history[replace ? 'replaceState' : 'pushState'](null, '', path);
  return render();
}

/** After a logout. `path` is where to go next. */
function signedOut(path = '/') {
  forgetLogin();
  user = null;
  afterLogin = '/';
  return go(path);
}

// The login ended by itself, for example after 7 days, or on another device.
addEventListener('signed-out', () => {
  user = null;
  render();
});
addEventListener('popstate', render);

// Links inside the site change the page without loading everything again.
addEventListener('click', (event) => {
  const link = event.target.closest('a[href^="/"]');
  if (!link || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || link.target) return;
  event.preventDefault();
  go(link.getAttribute('href'));
});

render();
