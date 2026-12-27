import { useCallback, useEffect, useRef, useState } from 'react';
import { apiClient, wsUrlFor } from './api';
import { applyBallToSnapshot, mergeSnapshot, type ConnStatus } from './realtime';
import type { Ball, HighlightItem, Snapshot } from './types';

const CACHE_PREFIX = 'krikbuzz:cache:';

export interface HomeLive {
  snapshot: Snapshot | null;
  balls: Ball[];
  status: ConnStatus;
  stale: boolean;
  lastUpdatedAt: number | null;
  error: string | null;
  retry: () => void;
}

/**
 * Shared live subscription for the home hero.
 *
 * Starts from one coherent snapshot + last contiguous sequence, then resumes the single
 * native WebSocket with since=<last seq>. No healthy-state polling, no private queries,
 * stale cache fallback while offline, and gap-triggered reconnect.
 */
export function useHomeLive(matchId: string): HomeLive {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [balls, setBalls] = useState<Ball[]>([]);
  const [status, setStatus] = useState<ConnStatus>('connecting');
  const [stale, setStale] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const snapRef = useRef<Snapshot | null>(null);
  const lastSeqRef = useRef(0);
  const socketRef = useRef<WebSocket | null>(null);
  const timerRef = useRef<number | null>(null);
  const attemptRef = useRef(0);
  const disposedRef = useRef(false);

  const applySnapshot = useCallback((incoming: Snapshot) => {
    const merged = mergeSnapshot(snapRef.current, incoming, lastSeqRef.current);
    snapRef.current = merged;
    setSnapshot(merged);
  }, []);

  useEffect(() => {
    disposedRef.current = false;
    snapRef.current = null;
    lastSeqRef.current = 0;
    setSnapshot(null);
    setBalls([]);
    setError(null);
    setStale(false);
    setStatus('connecting');

    function scheduleReconnect(immediate = false, reload = false) {
      if (disposedRef.current) return;
      if (timerRef.current) window.clearTimeout(timerRef.current);
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      setStatus(offline ? 'offline' : 'reconnecting');
      const attempt = attemptRef.current;
      attemptRef.current = Math.min(attempt + 1, 8);
      const base = immediate ? 80 : Math.min(10000, 500 * 2 ** attempt);
      const delay = immediate ? base : Math.round(base * (0.8 + Math.random() * 0.4));
      timerRef.current = window.setTimeout(() => {
        if (disposedRef.current) return;
        if (reload || !snapRef.current) void load();
        else connect();
      }, delay);
    }

    async function refreshSnapshot() {
      try {
        const snap = await apiClient.match(matchId);
        if (disposedRef.current) return;
        applySnapshot(snap);
        try {
          localStorage.setItem(CACHE_PREFIX + matchId, JSON.stringify({ snapshot: snap, at: Date.now() }));
        } catch {
          // storage unavailable
        }
      } catch {
        // keep last known score; connection status shows health
      }
    }

    function connect() {
      if (disposedRef.current) return;
      const current = socketRef.current;
      if (current && (current.readyState === WebSocket.OPEN || current.readyState === WebSocket.CONNECTING)) return;
      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrlFor(matchId, lastSeqRef.current));
      } catch {
        scheduleReconnect();
        return;
      }
      socketRef.current = ws;
      setStatus((s) => (s === 'offline' ? s : 'connecting'));

      ws.onopen = () => {
        if (!disposedRef.current && socketRef.current === ws) setStatus('catching_up');
      };

      ws.onmessage = (event) => {
        if (disposedRef.current || socketRef.current !== ws) return;
        let msg: any;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        switch (msg.type) {
          case 'ball': {
            const ball = msg as Ball;
            if (ball.seq <= lastSeqRef.current) return;
            if (ball.seq > lastSeqRef.current + 1) {
              // Gap: reconnect from the last applied sequence. Replay fills the gap in order.
              try {
                ws.close();
              } catch {
                // ignore
              }
              scheduleReconnect(true);
              return;
            }
            lastSeqRef.current = ball.seq;
            const prev = snapRef.current;
            if (prev) {
              const inningsChanged = ball.cycle !== prev.cycle || ball.innings !== prev.innings;
              // applyBallToSnapshot ignores seq <= snapshot.last_seq; sync snapshot cursor first.
              const base = ball.seq > prev.last_seq ? prev : { ...prev, last_seq: Math.min(prev.last_seq, ball.seq - 1) };
              const next = applyBallToSnapshot(inningsChanged ? { ...base, cycle: ball.cycle, innings: ball.innings, last_seq: ball.seq - 1 } : base, ball);
              snapRef.current = next;
              setSnapshot(next);
              if (inningsChanged) void refreshSnapshot();
            }
            setBalls((prevBalls) => (prevBalls.some((b) => b.seq === ball.seq) ? prevBalls : [...prevBalls.slice(-39), ball]));
            break;
          }
          case 'replay_complete': {
            attemptRef.current = 0;
            setStatus('live');
            setStale(false);
            if (!snapRef.current || Number(msg.lastSeq) > snapRef.current.last_seq) void refreshSnapshot();
            break;
          }
          case 'match_state':
          case 'innings_summary': {
            void refreshSnapshot();
            break;
          }
          case 'ping':
          default:
            break;
        }
      };

      ws.onclose = () => {
        if (disposedRef.current || socketRef.current !== ws) return;
        socketRef.current = null;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setStatus('offline');
          return;
        }
        scheduleReconnect();
      };
      ws.onerror = () => {
        // onclose handles reconnect
      };
    }

    async function load() {
      try {
        let recent = await apiClient.recent(matchId, 40);
        let snap = await apiClient.match(matchId);
        for (let i = 0; i < 3 && snap.last_seq > recent.last_seq; i += 1) {
          recent = await apiClient.recent(matchId, 40);
          snap = await apiClient.match(matchId);
        }
        const tail = recent.balls[recent.balls.length - 1];
        if (snap.last_seq < recent.last_seq && tail) {
          snap = { ...snap, score: tail.score, last_seq: recent.last_seq };
        }
        if (disposedRef.current) return;
        snapRef.current = snap;
        lastSeqRef.current = Math.max(snap.last_seq, recent.last_seq);
        const now = Date.now();
        setSnapshot(snap);
        setBalls(recent.balls.slice(-40));
        setLastUpdatedAt(now);
        setError(null);
        setStale(false);
        attemptRef.current = 0;
        try {
          localStorage.setItem(CACHE_PREFIX + matchId, JSON.stringify({ snapshot: snap, at: now }));
        } catch {
          // ignore
        }
        connect();
      } catch (err: any) {
        if (disposedRef.current) return;
        try {
          const raw = localStorage.getItem(CACHE_PREFIX + matchId);
          if (raw) {
            const cached = JSON.parse(raw);
            if (cached?.snapshot && cached.snapshot.id === matchId) {
              snapRef.current = cached.snapshot;
              lastSeqRef.current = Number(cached.snapshot.last_seq) || 0;
              setSnapshot(cached.snapshot);
              setBalls(cached.snapshot.this_over || []);
              setLastUpdatedAt(typeof cached.at === 'number' ? cached.at : null);
              setStale(true);
              scheduleReconnect(false, true);
              return;
            }
          }
        } catch {
          // ignore cache errors
        }
        setError(err?.message || 'Could not load the live match.');
        scheduleReconnect(false, true);
      }
    }

    const onOnline = () => {
      attemptRef.current = 0;
      if (timerRef.current) window.clearTimeout(timerRef.current);
      setStatus('reconnecting');
      void refreshSnapshot();
      connect();
    };
    const onOffline = () => setStatus('offline');
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    void load();

    return () => {
      disposedRef.current = true;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      if (timerRef.current) window.clearTimeout(timerRef.current);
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
  }, [matchId, tick]);

  const retry = useCallback(() => {
    attemptRef.current = 0;
    setTick((t) => t + 1);
  }, []);

  return { snapshot, balls, status, stale, lastUpdatedAt, error, retry };
}

export interface HighlightsRail {
  items: HighlightItem[];
  nextCursor: number | null;
  loading: boolean;
  error: string | null;
  loadMore: () => Promise<void>;
  refresh: () => Promise<void>;
  retry: () => void;
}

/** Completed-match archive rail: deduped by cycle, refreshed on completion and reconnect. */
export function useHighlightsRail(
  matchId: string,
  refreshKey: number | string | undefined,
  liveStatus: ConnStatus,
): HighlightsRail {
  const [items, setItems] = useState<HighlightItem[]>([]);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const wasLiveRef = useRef(liveStatus === 'live');

  const loadFirst = useCallback(async () => {
    try {
      const res = await apiClient.highlights(matchId, 8);
      setNextCursor(res.next_cursor);
      setItems((prev) => {
        const merged = new Map<number, HighlightItem>();
        for (const it of res.items) merged.set(it.cycle, it);
        for (const it of prev) if (!merged.has(it.cycle)) merged.set(it.cycle, it);
        return [...merged.values()].sort((a, b) => b.cycle - a.cycle);
      });
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Could not load match highlights.');
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    setLoading(true);
    void loadFirst();
  }, [loadFirst]);

  useEffect(() => {
    if (refreshKey !== undefined && refreshKey !== null) void loadFirst();
  }, [refreshKey, loadFirst]);

  useEffect(() => {
    if (liveStatus === 'live' && !wasLiveRef.current) void loadFirst();
    wasLiveRef.current = liveStatus === 'live';
  }, [liveStatus, loadFirst]);

  const loadMore = useCallback(async () => {
    if (nextCursor === null) return;
    try {
      const res = await apiClient.highlights(matchId, 8, nextCursor);
      setNextCursor(res.next_cursor);
      setItems((prev) => {
        const merged = new Map(prev.map((i) => [i.cycle, i] as const));
        for (const it of res.items) merged.set(it.cycle, it);
        return [...merged.values()].sort((a, b) => b.cycle - a.cycle);
      });
    } catch (err: any) {
      setError(err?.message || 'Could not load more highlights.');
    }
  }, [matchId, nextCursor]);

  const retry = useCallback(() => {
    setError(null);
    void loadFirst();
  }, [loadFirst]);

  return { items, nextCursor, loading, error, loadMore, refresh: loadFirst, retry };
}
