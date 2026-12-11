export class ApiError extends Error {
  /**
   * @param {number} status
   * @param {{ code?: string, message?: string, until?: number }} [error] The `error` of the body.
   */
  constructor(status, error = {}) {
    super(error.message ?? `Request failed (${status})`);
    this.status = status;
    this.code = error.code ?? 'ERROR';
    this.until = error.until;
  }
}

async function request(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error);
  return data;
}

export const api = {
  session: () => request('GET', '/api/auth/session'),
  login: (password) => request('POST', '/api/auth/login', { password }),
  logout: () => request('POST', '/api/auth/logout'),
  monitors: () => request('GET', '/api/monitors'),
  createMonitor: (monitor) => request('POST', '/api/monitors', monitor),
  updateMonitor: (id, monitor) => request('PUT', `/api/monitors/${id}`, monitor),
  deleteMonitor: (id) => request('DELETE', `/api/monitors/${id}`),
  pauseMonitor: (id) => request('POST', `/api/monitors/${id}/pause`),
  resumeMonitor: (id) => request('POST', `/api/monitors/${id}/resume`),
  events: (id) => request('GET', `/api/monitors/${id}/events`),
};

/** The sign-in page's text for a ban, in local time. */
export function banNotice(err) {
  const until = err.until ? new Date(err.until).toLocaleString() : 'later';
  return `Too many failed sign-ins. This IP address is blocked until ${until}.`;
}
