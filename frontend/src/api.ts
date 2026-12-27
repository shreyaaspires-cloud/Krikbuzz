import type {
  Ball,
  ChatMessage,
  DemoLeaderboardResponse,
  HighlightList,
  HighlightRecap,
  InningsSummary,
  LeaderEntry,
  MatchSummary,
  Prediction,
  ProfileResponse,
  PublicProfile,
  Scorecard,
  Snapshot,
  User,
} from './types';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export class ApiError extends Error {
  status: number;
  code: string;
  retryAfter: number | null;

  constructor(status: number, code: string, message: string, retryAfter: number | null = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  token?: string | null;
  signal?: AbortSignal;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const token = options.token === undefined ? authToken : options.token;
  if (token) headers.Authorization = `Bearer ${token}`;
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch {
    throw new ApiError(0, 'network_error', 'Network error. Check your connection and try again.');
  }
  let data: any = null;
  const text = await response.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const detail = data && typeof data === 'object' ? data.detail : null;
    const code = detail && typeof detail === 'object' && detail.code ? String(detail.code) : 'error';
    const message =
      detail && typeof detail === 'object' && detail.message
        ? String(detail.message)
        : `Request failed (${response.status})`;
    const retryHeader = response.headers.get('Retry-After');
    const retryAfter = retryHeader ? Number.parseInt(retryHeader, 10) : null;
    throw new ApiError(response.status, code, message, Number.isFinite(retryAfter) ? retryAfter : null);
  }
  return data as T;
}

export function wsUrlFor(matchId: string, since: number): string {
  let base = import.meta.env.VITE_WS_URL || '';
  if (!base && import.meta.env.VITE_API_URL) {
    base = import.meta.env.VITE_API_URL.replace(/^http/i, 'ws');
  }
  if (!base) {
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    base = `${proto}://${window.location.host}`;
  }
  base = base.replace(/\/$/, '');
  return `${base}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
}

export const apiClient = {
  health: () => api<{ status: string }>('/api/health'),
  signup: (email: string, password: string, name: string) =>
    api<{ token: string; user: User }>('/api/auth/signup', { method: 'POST', body: { email, password, name }, token: null }),
  login: (email: string, password: string) =>
    api<{ token: string; user: User }>('/api/auth/login', { method: 'POST', body: { email, password }, token: null }),
  me: (token?: string | null) => api<ProfileResponse>('/api/me', { token }),
  matches: () => api<{ matches: MatchSummary[] }>('/api/matches'),
  match: (id: string) => api<Snapshot>(`/api/matches/${encodeURIComponent(id)}`),
  recent: (id: string, limit = 60) =>
    api<{ balls: Ball[]; last_seq: number }>(`/api/matches/${encodeURIComponent(id)}/recent?limit=${limit}`),
  scorecard: (id: string) => api<Scorecard>(`/api/matches/${encodeURIComponent(id)}/scorecard`),
  summary: (id: string) => api<{ summaries: InningsSummary[] }>(`/api/matches/${encodeURIComponent(id)}/summary`),
  highlights: (id: string, limit = 8, before?: number | null) =>
    api<HighlightList>(
      `/api/matches/${encodeURIComponent(id)}/highlights?limit=${limit}${before ? `&before=${before}` : ''}`,
    ),
  highlightRecap: (id: string, cycle: number) =>
    api<HighlightRecap>(`/api/matches/${encodeURIComponent(id)}/highlights/${cycle}`),
  leaderboard: (id: string) =>
    api<{ leaderboard: LeaderEntry[]; entries: LeaderEntry[] }>(`/api/matches/${encodeURIComponent(id)}/leaderboard`),
  demoLeaderboard: (id: string) =>
    api<DemoLeaderboardResponse>(`/api/matches/${encodeURIComponent(id)}/leaderboard/demo`),
  publicProfile: (id: string, userId: string) =>
    api<PublicProfile>(`/api/matches/${encodeURIComponent(id)}/leaderboard/profile/${encodeURIComponent(userId)}`),
  predictionsMe: (id: string) =>
    api<{ predictions: Prediction[] }>(`/api/matches/${encodeURIComponent(id)}/predictions/me`),
  predict: (id: string, innings: number, over: number, bucket: string) =>
    api<Prediction>(`/api/matches/${encodeURIComponent(id)}/predictions`, {
      method: 'POST',
      body: { innings, over, bucket },
    }),
  chat: (id: string) => api<{ messages: ChatMessage[] }>(`/api/matches/${encodeURIComponent(id)}/chat?limit=50`),
  postChat: (id: string, text: string) =>
    api<ChatMessage>(`/api/matches/${encodeURIComponent(id)}/chat`, { method: 'POST', body: { text } }),
  ask: (id: string, question: string) =>
    api<{ answer: string }>(`/api/matches/${encodeURIComponent(id)}/ask`, { method: 'POST', body: { question } }),
  askDetailed: async (
    id: string,
    question: string,
    lastPlayerId?: string | null,
  ): Promise<{ answer: string; supported: boolean; intent: string; source: 'verified_sql' | 'intent_llm' | 'unsupported'; player: string | null }> => {
    const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': 'application/json' };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    let response: Response;
    try {
      response = await fetch(`${API_BASE}/api/matches/${encodeURIComponent(id)}/ask`, {
        method: 'POST',
        headers,
        body: JSON.stringify(lastPlayerId ? { question, last_player: lastPlayerId } : { question }),
      });
    } catch {
      throw new ApiError(0, 'network_error', 'Network error. Check your connection and try again.');
    }
    const text = await response.text();
    let data: any = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    if (!response.ok) {
      const detail = data && typeof data === 'object' ? data.detail : null;
      const code = detail && typeof detail === 'object' && detail.code ? String(detail.code) : 'error';
      const message =
        detail && typeof detail === 'object' && detail.message
          ? String(detail.message)
          : `Request failed (${response.status})`;
      const retryHeader = response.headers.get('Retry-After');
      const retryAfter = retryHeader ? Number.parseInt(retryHeader, 10) : null;
      throw new ApiError(response.status, code, message, Number.isFinite(retryAfter) ? retryAfter : null);
    }
    const answer = String(data?.answer ?? '');
    const supportedHeader = response.headers.get('X-Ask-Supported');
    const intentHeader = response.headers.get('X-Ask-Intent') || 'unknown';
    const sourceHeader = response.headers.get('X-Ask-Source');
    const inferredUnsupported = answer.toLowerCase().startsWith("i can't answer that");
    const supported = supportedHeader ? supportedHeader === 'true' : !inferredUnsupported;
    const source: 'verified_sql' | 'intent_llm' | 'unsupported' =
      sourceHeader === 'verified_sql' || sourceHeader === 'intent_llm' || sourceHeader === 'unsupported'
        ? sourceHeader
        : supported
          ? 'verified_sql'
          : 'unsupported';
    const playerHeader = response.headers.get('X-Ask-Player');
    const player = playerHeader && playerHeader.trim() ? playerHeader.trim() : null;
    return { answer, supported, intent: intentHeader, source, player };
  },
  pushConfig: () => api<{ enabled: boolean; public_key: string | null }>('/api/push/config'),
  pushSubscribe: (sub: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
    api<{ ok: boolean }>('/api/push/subscribe', { method: 'POST', body: sub }),
  pushUnsubscribe: (endpoint: string) =>
    api<{ ok: boolean }>('/api/push/unsubscribe', { method: 'POST', body: { endpoint } }),
  simulate: (id: string) => api<{ ok: boolean }>(`/api/matches/${encodeURIComponent(id)}/simulate`, { method: 'POST' }),
};
