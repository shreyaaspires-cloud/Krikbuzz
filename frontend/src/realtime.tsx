import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { apiClient, wsUrlFor } from './api';
import type {
  Ball,
  ChatMessage,
  InningsSummary,
  LeaderEntry,
  PredictionTarget,
  Snapshot,
} from './types';

export type ConnStatus = 'connecting' | 'catching_up' | 'live' | 'reconnecting' | 'offline';

export interface LiveState {
  snapshot: Snapshot | null;
  balls: Ball[];
  lastSeq: number;
  chat: ChatMessage[];
  leaderboard: LeaderEntry[] | null;
  leaderboardVersion: number;
  online: number | null;
  summaries: InningsSummary[];
  loaded: boolean;
}

export type LiveAction =
  | { type: 'init'; snapshot: Snapshot | null; balls: Ball[]; lastSeq: number; chat: ChatMessage[]; leaderboard: LeaderEntry[]; summaries: InningsSummary[]; cached: boolean }
  | { type: 'snapshot'; snapshot: Snapshot }
  | { type: 'ball'; ball: Ball }
  | { type: 'commentary'; seq: number; text: string; status: Ball['commentary_status'] }
  | { type: 'chat'; message: ChatMessage }
  | { type: 'leaderboard'; entries: LeaderEntry[] }
  | { type: 'presence'; count: number }
  | { type: 'match_state'; cycle: number; innings: number; predictionTarget: PredictionTarget | null }
  | { type: 'innings_summary'; summary: InningsSummary }
  | { type: 'set_last_seq'; lastSeq: number };

export const initialLiveState: LiveState = {
  snapshot: null,
  balls: [],
  lastSeq: 0,
  chat: [],
  leaderboard: null,
  leaderboardVersion: 0,
  online: null,
  summaries: [],
  loaded: false,
};

export function applyBallToSnapshot(s: Snapshot, ball: Ball): Snapshot {
  if (ball.seq <= s.last_seq) return s;
  const sameInnings = ball.cycle === s.cycle && ball.innings === s.innings;
  if (!sameInnings) {
    return { ...s, score: ball.score, last_seq: ball.seq };
  }
  const striker = { ...s.striker };
  const nonStriker = { ...s.non_striker };
  const bowler = s.bowler ? { ...s.bowler } : null;
  const faced = ball.extra_type !== 'wide';

  const addBat = (batter: typeof striker) => {
    if (batter.id !== ball.batter_id) return;
    batter.runs += ball.runs_bat;
    if (faced) batter.balls += 1;
    if (ball.runs_bat === 4) batter.fours += 1;
    if (ball.runs_bat === 6) batter.sixes += 1;
    batter.strike_rate = batter.balls ? Number(((100 * batter.runs) / batter.balls).toFixed(2)) : 0;
  };
  addBat(striker);
  addBat(nonStriker);

  if (bowler && bowler.id === ball.bowler_id) {
    bowler.runs += ball.runs;
    if (ball.is_legal) bowler.legal_balls += 1;
    if (ball.wicket) bowler.wickets += 1;
    bowler.overs = `${Math.floor(bowler.legal_balls / 6)}.${bowler.legal_balls % 6}`;
    bowler.economy = bowler.legal_balls ? Number(((6 * bowler.runs) / bowler.legal_balls).toFixed(2)) : 0;
  }

  let currentOver = s.current_over;
  let thisOver = s.this_over;
  if (ball.over === currentOver) {
    thisOver = [...thisOver.filter((b) => b.seq !== ball.seq), ball].slice(-24);
  } else if (ball.over === currentOver + 1 && ball.ball === 1) {
    currentOver = ball.over;
    thisOver = [ball];
  }

  let nextStriker = striker;
  let nextNonStriker = nonStriker;
  if (!ball.wicket && ball.runs_bat % 2 === 1) {
    [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
  }
  if (ball.is_legal && ball.ball === 6) {
    [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
    currentOver = ball.over + 1;
    thisOver = [];
  }

  let freeHit = s.free_hit;
  if (ball.extra_type === 'no_ball') freeHit = true;
  else if (ball.extra_type === 'wide') freeHit = s.free_hit;
  else freeHit = false;

  const wides = s.extras.wides + (ball.extra_type === 'wide' ? 1 : 0);
  const noBalls = s.extras.no_balls + (ball.extra_type === 'no_ball' ? 1 : 0);

  return {
    ...s,
    score: ball.score,
    last_seq: ball.seq,
    striker: nextStriker,
    non_striker: nextNonStriker,
    bowler,
    current_over: currentOver,
    this_over: thisOver,
    free_hit: freeHit,
    extras: { wides, no_balls: noBalls, total: wides + noBalls },
  };
}

export function mergeSnapshot(prev: Snapshot | null, incoming: Snapshot, localLastSeq: number): Snapshot {
  if (!prev) return incoming;
  if (incoming.last_seq >= localLastSeq) return incoming;
  // Never let an older snapshot overwrite newer live state.
  return {
    ...incoming,
    score: prev.score,
    last_seq: prev.last_seq,
    this_over: prev.this_over,
    striker: prev.striker,
    non_striker: prev.non_striker,
    bowler: prev.bowler,
    current_over: prev.current_over,
    extras: prev.extras,
    free_hit: prev.free_hit,
  };
}

export function reduceBall(prev: LiveState, ball: Ball): { status: 'ok' | 'duplicate' | 'gap'; state: LiveState } {
  if (ball.seq <= prev.lastSeq) return { status: 'duplicate', state: prev };
  if (ball.seq > prev.lastSeq + 1) return { status: 'gap', state: prev };
  const snapshot = prev.snapshot
    ? ball.seq > prev.snapshot.last_seq
      ? applyBallToSnapshot(prev.snapshot, ball)
      : prev.snapshot
    : null;
  let balls = prev.balls.some((b) => b.seq === ball.seq) ? prev.balls : [...prev.balls, ball];
  if (balls.length > 300) balls = balls.slice(-300);
  return { status: 'ok', state: { ...prev, snapshot, balls, lastSeq: ball.seq } };
}

const updateBallCommentary = (balls: Ball[], seq: number, text: string, status: Ball['commentary_status']) =>
  balls.map((b) => (b.seq === seq ? { ...b, commentary: text, commentary_status: status } : b));

export function liveReducer(state: LiveState, action: LiveAction): LiveState {
  switch (action.type) {
    case 'init':
      return {
        ...initialLiveState,
        snapshot: action.snapshot,
        balls: action.balls,
        lastSeq: action.lastSeq,
        chat: action.chat,
        leaderboard: action.leaderboard,
        summaries: action.summaries,
        loaded: true,
      };
    case 'snapshot':
      return {
        ...state,
        snapshot: mergeSnapshot(state.snapshot, action.snapshot, state.lastSeq),
        loaded: true,
      };
    case 'ball': {
      const result = reduceBall(state, action.ball);
      if (result.status !== 'ok') return state;
      return result.state;
    }
    case 'commentary':
      return {
        ...state,
        balls: updateBallCommentary(state.balls, action.seq, action.text, action.status),
        snapshot: state.snapshot
          ? {
              ...state.snapshot,
              this_over: updateBallCommentary(state.snapshot.this_over, action.seq, action.text, action.status),
            }
          : state.snapshot,
      };
    case 'chat': {
      const idx = state.chat.findIndex((m) => m.id === action.message.id);
      if (idx !== -1) {
        const existing = state.chat[idx];
        // Preserve user_id if REST response arrives after the WebSocket broadcast.
        if (!existing.user_id && action.message.user_id) {
          const next = [...state.chat];
          next[idx] = { ...existing, user_id: action.message.user_id };
          return { ...state, chat: next };
        }
        return state;
      }
      return { ...state, chat: [...state.chat, action.message].slice(-120) };
    }
    case 'leaderboard':
      return { ...state, leaderboard: action.entries, leaderboardVersion: state.leaderboardVersion + 1 };
    case 'presence':
      return { ...state, online: action.count };
    case 'match_state':
      if (!state.snapshot) return state;
      return {
        ...state,
        snapshot: {
          ...state.snapshot,
          cycle: action.cycle,
          innings: action.innings,
          predictionTarget: action.predictionTarget,
        },
      };
    case 'innings_summary': {
      const existing = state.summaries.find(
        (s) => s.cycle === action.summary.cycle && s.innings === action.summary.innings,
      );
      if (existing) {
        // Later AI-phrased update replaces the factual fallback for the same cycle/innings.
        if (action.summary.phrased_by === 'ai' && existing.phrased_by !== 'ai') {
          return {
            ...state,
            summaries: state.summaries.map((s) => (s === existing ? { ...s, ...action.summary } : s)),
          };
        }
        return state;
      }
      return { ...state, summaries: [action.summary, ...state.summaries].slice(0, 6) };
    }
    case 'set_last_seq':
      return { ...state, lastSeq: Math.max(state.lastSeq, action.lastSeq) };
    default:
      return state;
  }
}

function snapshotCacheKey(matchId: string): string {
  return `krikbuzz:cache:${matchId}`;
}

interface MatchContextValue {
  matchId: string;
  state: LiveState;
  status: ConnStatus;
  error: string | null;
  stale: boolean;
  lastUpdatedAt: number | null;
  refreshSnapshot: () => Promise<void>;
  refreshAux: () => Promise<void>;
  appendChat: (message: ChatMessage) => void;
  retry: () => void;
}

const MatchContext = createContext<MatchContextValue | null>(null);

export function MatchProvider({ matchId, children }: { matchId: string; children: ReactNode }) {
  const [state, dispatch] = useReducer(liveReducer, initialLiveState);
  const [status, setStatus] = useState<ConnStatus>('connecting');
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const stateRef = useRef(state);
  stateRef.current = state;
  const socketRef = useRef<WebSocket | null>(null);
  const attemptRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const heartbeatTimerRef = useRef<number | null>(null);
  const disposedRef = useRef(false);
  const cursorRef = useRef(0);
  const genRef = useRef(0);

  const refreshSnapshot = useCallback(async () => {
    const gen = genRef.current;
    try {
      const snap = await apiClient.match(matchId);
      if (disposedRef.current || gen !== genRef.current) return;
      dispatch({ type: 'snapshot', snapshot: snap });
      const now = Date.now();
      setLastUpdatedAt(now);
      try {
        localStorage.setItem(snapshotCacheKey(matchId), JSON.stringify({ snapshot: snap, at: now }));
      } catch {
        // storage full or unavailable
      }
    } catch {
      // keep last known state; connection status shows health
    }
  }, [matchId]);

  const refreshAux = useCallback(async () => {
    const gen = genRef.current;
    try {
      const [lb, summary, chat] = await Promise.all([
        apiClient.leaderboard(matchId),
        apiClient.summary(matchId),
        apiClient.chat(matchId).catch(() => null),
      ]);
      if (disposedRef.current || gen !== genRef.current) return;
      dispatch({ type: 'leaderboard', entries: lb.leaderboard });
      for (const s of [...summary.summaries].reverse()) {
        dispatch({ type: 'innings_summary', summary: s });
      }
      if (chat) {
        for (const m of chat.messages) dispatch({ type: 'chat', message: m });
      }
    } catch {
      // ignore auxiliary refresh failures
    }
  }, [matchId]);

  // Initial load: coherent snapshot + recent + aux, then one match-scoped WS with retry & heartbeat.
  useEffect(() => {
    const gen = ++genRef.current;
    disposedRef.current = false;
    cursorRef.current = 0;
    attemptRef.current = 0;
    setError(null);
    setStale(false);
    setStatus('connecting');

    function clearTimers() {
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (heartbeatTimerRef.current) {
        window.clearTimeout(heartbeatTimerRef.current);
        heartbeatTimerRef.current = null;
      }
    }

    function armHeartbeat(ws: WebSocket) {
      if (heartbeatTimerRef.current) window.clearTimeout(heartbeatTimerRef.current);
      heartbeatTimerRef.current = window.setTimeout(() => {
        if (disposedRef.current || gen !== genRef.current || socketRef.current !== ws) return;
        try {
          ws.close();
        } catch {
          // ignore
        }
        socketRef.current = null;
        scheduleReconnect();
      }, 38000);
    }

    function scheduleReconnect(immediate = false, reloadAfterFailure = false) {
      if (disposedRef.current || gen !== genRef.current) return;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      setStatus(offline ? 'offline' : 'reconnecting');
      const attempt = attemptRef.current;
      attemptRef.current = Math.min(attempt + 1, 8);
      const base = immediate ? 80 : Math.min(10000, 500 * 2 ** attempt);
      const delay = immediate ? base : Math.round(base * (0.8 + Math.random() * 0.4));
      reconnectTimerRef.current = window.setTimeout(() => {
        if (disposedRef.current || gen !== genRef.current) return;
        if (reloadAfterFailure || !stateRef.current.loaded) {
          void load();
        } else {
          connect();
        }
      }, delay);
    }

    async function load() {
      if (disposedRef.current || gen !== genRef.current) return;
      try {
        let recent = await apiClient.recent(matchId, 60);
        let snapshot = await apiClient.match(matchId);
        for (let i = 0; i < 3 && snapshot.last_seq > recent.last_seq; i += 1) {
          recent = await apiClient.recent(matchId, 60);
          snapshot = await apiClient.match(matchId);
        }
        const tail = recent.balls[recent.balls.length - 1];
        if (snapshot.last_seq < recent.last_seq && tail) {
          snapshot = { ...snapshot, score: tail.score, last_seq: recent.last_seq };
        }
        const [chatRes, lbRes, sumRes] = await Promise.all([
          apiClient.chat(matchId).catch(() => ({ messages: [] })),
          apiClient.leaderboard(matchId).catch(() => ({ leaderboard: [], entries: [] })),
          apiClient.summary(matchId).catch(() => ({ summaries: [] })),
        ]);
        if (disposedRef.current || gen !== genRef.current) return;
        const now = Date.now();
        cursorRef.current = Math.min(recent.last_seq, snapshot.last_seq);
        if (recent.balls.length > 0) {
          const maxContig = recent.balls[recent.balls.length - 1].seq;
          cursorRef.current = Math.max(cursorRef.current, maxContig);
        }
        dispatch({
          type: 'init',
          snapshot,
          balls: recent.balls,
          lastSeq: cursorRef.current,
          chat: chatRes.messages,
          leaderboard: lbRes.leaderboard,
          summaries: sumRes.summaries,
          cached: false,
        });
        setLastUpdatedAt(now);
        setError(null);
        setStale(false);
        attemptRef.current = 0;
        try {
          localStorage.setItem(snapshotCacheKey(matchId), JSON.stringify({ snapshot, at: now }));
        } catch {
          // ignore
        }
        connect();
      } catch (err: any) {
        if (disposedRef.current || gen !== genRef.current) return;
        let restored = false;
        try {
          const raw = localStorage.getItem(snapshotCacheKey(matchId));
          if (raw) {
            const cached = JSON.parse(raw);
            if (cached?.snapshot && cached.snapshot.id === matchId) {
              const savedAt = typeof cached.at === 'number' ? cached.at : null;
              cursorRef.current = Number(cached.snapshot.last_seq) || 0;
              dispatch({
                type: 'init',
                snapshot: cached.snapshot,
                balls: cached.snapshot.this_over || [],
                lastSeq: cursorRef.current,
                chat: [],
                leaderboard: [],
                summaries: [],
                cached: true,
              });
              setLastUpdatedAt(savedAt);
              setStale(true);
              restored = true;
            }
          }
        } catch {
          // ignore cache errors
        }
        if (!restored) {
          setError(err?.message || 'Could not load the match.');
        }
        // Always schedule automatic retry — never wait solely for browser online event.
        scheduleReconnect(false, true);
      }
    }

    function connect() {
      if (disposedRef.current || gen !== genRef.current) return;
      if (
        socketRef.current &&
        (socketRef.current.readyState === WebSocket.OPEN || socketRef.current.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }
      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrlFor(matchId, cursorRef.current));
      } catch {
        scheduleReconnect();
        return;
      }
      socketRef.current = ws;
      setStatus((s) => (s === 'offline' ? s : 'connecting'));

      ws.onopen = () => {
        if (disposedRef.current || gen !== genRef.current || socketRef.current !== ws) return;
        setStatus('catching_up');
        armHeartbeat(ws);
      };

      ws.onmessage = (event) => {
        if (disposedRef.current || gen !== genRef.current || socketRef.current !== ws) return;
        armHeartbeat(ws);
        let msg: any;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        switch (msg.type) {
          case 'ball': {
            const ball = msg as Ball;
            const current = stateRef.current;
            if (ball.seq <= cursorRef.current) return;
            if (ball.seq > cursorRef.current + 1) {
              try {
                ws.close();
              } catch {
                // ignore
              }
              socketRef.current = null;
              scheduleReconnect(true);
              return;
            }
            dispatch({ type: 'ball', ball });
            cursorRef.current = ball.seq;
            setLastUpdatedAt(Date.now());
            const snap = current.snapshot;
            const overEnded = ball.is_legal && ball.ball === 6;
            const inningsChanged = !!snap && (ball.cycle !== snap.cycle || ball.innings !== snap.innings);
            if (ball.wicket || overEnded || inningsChanged) {
              window.setTimeout(() => void refreshSnapshot(), 40);
            }
            if (inningsChanged) {
              window.setTimeout(() => void refreshAux(), 80);
            }
            break;
          }
          case 'commentary':
            dispatch({ type: 'commentary', seq: Number(msg.ball_seq), text: String(msg.text), status: msg.status });
            break;
          case 'chat':
            dispatch({
              type: 'chat',
              message: {
                id: msg.id,
                user_id: msg.user_id ?? undefined,
                name: msg.name,
                text: msg.text,
                at: msg.at,
              },
            });
            break;
          case 'leaderboard':
            dispatch({ type: 'leaderboard', entries: msg.entries || [] });
            break;
          case 'presence':
            dispatch({ type: 'presence', count: Number(msg.count) || 0 });
            break;
          case 'match_state': {
            const prevSnap = stateRef.current.snapshot;
            dispatch({
              type: 'match_state',
              cycle: Number(msg.cycle),
              innings: Number(msg.innings),
              predictionTarget: msg.predictionTarget ?? null,
            });
            if (prevSnap && (prevSnap.cycle !== Number(msg.cycle) || prevSnap.innings !== Number(msg.innings))) {
              void refreshSnapshot();
              void refreshAux();
            }
            break;
          }
          case 'innings_summary':
            dispatch({
              type: 'innings_summary',
              summary: {
                cycle: Number(msg.cycle),
                innings: Number(msg.innings),
                highlights: msg.highlights || [],
                phrased_by: msg.phrased_by || 'facts',
              },
            });
            void refreshSnapshot();
            if ((msg.phrased_by || 'facts') !== 'ai') void refreshAux();
            break;
          case 'replay_complete': {
            const head = Number(msg.lastSeq) || 0;
            if (head > 0 && cursorRef.current < head) {
              // Local cursor is still behind watermark: reload coherent baseline instead of claiming live.
              void load();
              return;
            }
            attemptRef.current = 0;
            setStatus('live');
            setStale(false);
            setLastUpdatedAt((prev) => prev ?? Date.now());
            void refreshSnapshot();
            void refreshAux();
            break;
          }
          case 'ping':
          default:
            break;
        }
      };

      ws.onclose = () => {
        if (disposedRef.current || gen !== genRef.current || socketRef.current !== ws) return;
        socketRef.current = null;
        if (heartbeatTimerRef.current) {
          window.clearTimeout(heartbeatTimerRef.current);
          heartbeatTimerRef.current = null;
        }
        scheduleReconnect();
      };
      ws.onerror = () => {
        // onclose handles reconnect
      };
    }

    void load();

    const handleOnline = () => {
      if (disposedRef.current || gen !== genRef.current) return;
      attemptRef.current = 0;
      clearTimers();
      setStatus('reconnecting');
      if (!stateRef.current.loaded || stale) {
        void load();
      } else {
        void refreshSnapshot();
        if (!socketRef.current) connect();
      }
    };
    const handleOffline = () => {
      if (disposedRef.current || gen !== genRef.current) return;
      setStatus('offline');
    };
    const handleVisibility = () => {
      if (disposedRef.current || gen !== genRef.current) return;
      if (document.visibilityState === 'visible' && (!socketRef.current || socketRef.current.readyState !== WebSocket.OPEN)) {
        attemptRef.current = 0;
        clearTimers();
        if (!stateRef.current.loaded) void load();
        else connect();
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      disposedRef.current = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
      clearTimers();
      if (socketRef.current) {
        const ws = socketRef.current;
        socketRef.current = null;
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchId, reloadTick]);

  const retry = useCallback(() => {
    setError(null);
    attemptRef.current = 0;
    setReloadTick((t) => t + 1);
  }, []);

  const appendChat = useCallback((message: ChatMessage) => {
    dispatch({ type: 'chat', message });
  }, []);

  const value = useMemo<MatchContextValue>(
    () => ({
      matchId,
      state,
      status,
      error,
      stale,
      lastUpdatedAt,
      refreshSnapshot,
      refreshAux,
      appendChat,
      retry,
    }),
    [matchId, state, status, error, stale, lastUpdatedAt, refreshSnapshot, refreshAux, appendChat, retry],
  );

  return <MatchContext.Provider value={value}>{children}</MatchContext.Provider>;
}

export function useMatch(): MatchContextValue {
  const ctx = useContext(MatchContext);
  if (!ctx) throw new Error('useMatch must be used inside MatchProvider');
  return ctx;
}
