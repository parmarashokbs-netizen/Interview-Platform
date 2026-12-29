// Kept in memory only, so a script on the page cannot find it in storage later.
let accessToken;
let refreshing;

// Only a note that a login cookie probably exists: it saves visitors a request that must fail.
const LOGIN_NOTE = 'signedIn';
export const mayBeSignedIn = () => localStorage.getItem(LOGIN_NOTE) !== null;

export function rememberLogin(token) {
  accessToken = token;
  localStorage.setItem(LOGIN_NOTE, '1');
}
export function forgetLogin() {
  accessToken = undefined;
  localStorage.removeItem(LOGIN_NOTE);
}

export class ApiError extends Error {
  constructor(message, { code, status, retryAfter } = {}) {
    super(message);
    Object.assign(this, { code, status, retryAfter });
  }
}

function describeError(error, res) {
  const seconds = Number(res.headers.get('Retry-After'));
  if (error?.code === 'RATE_LIMITED' && seconds) {
    return `Too many tries. Please wait ${seconds < 90 ? `${seconds} seconds` : `${Math.ceil(seconds / 60)} minutes`}.`;
  }
  return error?.message ?? 'The server did not answer properly. Please try again.';
}

async function send(method, path, body) {
  const isFile = body instanceof FormData;
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
        ...(body && !isFile && { 'Content-Type': 'application/json' }),
      },
      body: isFile ? body : body && JSON.stringify(body),
    });
  } catch {
    throw new ApiError('Could not reach the server. Check your connection and try again.', { code: 'OFFLINE' });
  }
  const data = await res.json().catch(() => undefined); // 204 has no body
  if (res.ok) return data;
  throw new ApiError(describeError(data?.error, res), { code: data?.error?.code, status: res.status });
}

/** Swaps the login cookie for a new access token. Calls at the same time share one request. */
function refresh() {
  refreshing ??= send('POST', '/auth/refresh')
    .then((data) => rememberLogin(data.accessToken))
    .catch((err) => {
      if (err.status === 401) {
        forgetLogin();
        dispatchEvent(new Event('signed-out'));
      }
      throw err;
    })
    .finally(() => (refreshing = undefined));
  return refreshing;
}

/** Calls the API. Gets a new access token first, or again, when that is needed. */
export async function api(method, path, body) {
  const needsLogin = !path.startsWith('/auth/') || path === '/auth/logout-all';
  if (needsLogin && !accessToken) await refresh();
  try {
    return await send(method, path, body);
  } catch (err) {
    if (!needsLogin || err.status !== 401 || err.code === 'INVALID_CREDENTIALS') throw err;
    await refresh();
    return send(method, path, body);
  }
}
