const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';
const CACHE_PREFIX = 'krikbuzz_cache_match_';

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveAuth(token, user) {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {}
}

export function clearAuth() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch {}
}

export function cacheMatchSnapshot(matchId, payload) {
  try {
    localStorage.setItem(
      `${CACHE_PREFIX}${matchId}`,
      JSON.stringify({ savedAt: Date.now(), ...payload })
    );
  } catch {}
}

export function readCachedMatchSnapshot(matchId) {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${matchId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function request(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const activeToken = token !== undefined ? token : getStoredToken();
  if (activeToken) {
    headers.Authorization = `Bearer ${activeToken}`;
  }

  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const err = new Error(data?.reason || data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request('/api/health'),
  signup: (payload) => request('/api/auth/signup', { method: 'POST', body: payload, token: '' }),
  login: (payload) => request('/api/auth/login', { method: 'POST', body: payload, token: '' }),
  me: () => request('/api/auth/me'),
  listMatches: () => request('/api/matches'),
  getMatch: (id) => request(`/api/matches/${encodeURIComponent(id)}`),
  getBalls: (id, since = 0) => request(`/api/matches/${encodeURIComponent(id)}/balls?since=${since}`),
  getLeaderboard: (id) => request(`/api/matches/${encodeURIComponent(id)}/leaderboard`),
  getMyPredictions: (id) => request(`/api/matches/${encodeURIComponent(id)}/predictions/me`),
  submitPrediction: (id, payload) =>
    request(`/api/matches/${encodeURIComponent(id)}/predictions`, { method: 'POST', body: payload }),
  getChat: (id, limit = 50) => request(`/api/matches/${encodeURIComponent(id)}/chat?limit=${limit}`),
  sendChat: (id, text) =>
    request(`/api/matches/${encodeURIComponent(id)}/chat`, { method: 'POST', body: { text } }),
  askMatch: (id, question) =>
    request(`/api/matches/${encodeURIComponent(id)}/ask`, { method: 'POST', body: { question } }),
  simulate: (id, payload = {}) =>
    request(`/api/matches/${encodeURIComponent(id)}/simulate`, { method: 'POST', body: payload }),
};
