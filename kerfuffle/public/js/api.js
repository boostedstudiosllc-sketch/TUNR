// One place that talks to the server. Every failure becomes an Error whose message can be shown as it is.
export class ApiError extends Error {
  constructor(message, code, status) { super(message); this.code = code; this.status = status; }
}

export async function api(method, path, body) {
  let res;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: method === 'GET' ? {} : { 'content-type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(20000),
    });
  } catch (error) {
    if (error.name === 'TimeoutError') throw new ApiError('The server took longer than 20 seconds to answer. Try again in a moment.', 'timeout', 0);
    throw new ApiError(navigator.onLine === false
      ? 'You are offline. Reconnect and try again.'
      : 'Could not reach the server. Your connection may have dropped, or the server may be down.', 'network', 0);
  }
  let data = null;
  try { data = await res.json(); } catch { /* handled below: the answer was not JSON */ }
  if (!res.ok) {
    throw new ApiError(data?.error?.message || `The server had a problem and gave no reason. (code ${res.status})`, data?.error?.code || 'unknown', res.status);
  }
  if (data === null && res.status !== 204) throw new ApiError('The server sent back something unreadable. Reload the page and try again.', 'bad_answer', res.status);
  return data;
}
export const get = (path) => api('GET', path);
export const post = (path, body) => api('POST', path, body);
