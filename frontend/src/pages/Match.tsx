import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ApiError, apiClient } from '../api';
import { useAuth } from '../auth';
import {
  BallChip,
  BallFeedItem,
  ErrorState,
  EmptyState,
  LeaderboardList,
  LoginGate,
  MachineBadge,
  PageShell,
  ScoreStrip,
  ScoreSkeleton,
  Sheet,
  Skeleton,
  SummaryCard,
} from '../components';
import { useMatch } from '../realtime';
import { MatchProvider } from '../realtime';
import type { Ball, Bucket, ChatMessage, Prediction, Scorecard } from '../types';
import { BUCKETS, formatTime } from '../utils';
import { PredictionHistoryList } from './Profile';

type TabKey = 'live' | 'scorecard' | 'commentary' | 'predict' | 'chat';
const ALL_TABS: { key: TabKey; label: string }[] = [
  { key: 'live', label: 'Live' },
  { key: 'scorecard', label: 'Scorecard' },
  { key: 'commentary', label: 'Commentary' },
  { key: 'predict', label: 'Predict' },
  { key: 'chat', label: 'Chat' },
];
const DESKTOP_TABS: TabKey[] = ['live', 'scorecard', 'commentary'];

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : false,
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const handler = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);
  return isDesktop;
}

function useRetryCountdown(retryUntil: number | null, clear: () => void) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!retryUntil) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [retryUntil]);
  const remaining = retryUntil ? Math.max(0, Math.ceil((retryUntil - now) / 1000)) : 0;
  useEffect(() => {
    if (retryUntil && remaining <= 0) clear();
  }, [retryUntil, remaining, clear]);
  return remaining;
}

/* ------------------------------------------------------------------ live */
function LivePanel({ onAsk }: { onAsk: () => void }) {
  const { state } = useMatch();
  const snapshot = state.snapshot!;
  const inningsBalls = useMemo(
    () =>
      state.balls
        .filter((b) => b.cycle === snapshot.cycle && b.innings === snapshot.innings)
        .slice(-40)
        .reverse(),
    [state.balls, snapshot.cycle, snapshot.innings],
  );
  const summaries = state.summaries.filter((s) => s.cycle === snapshot.cycle || s.cycle === snapshot.cycle - 1);
  return (
    <div className="space-y-3">
      {snapshot.last_result && (
        <div className="rounded-2xl border border-accent/30 bg-accent/10 px-4 py-3 text-sm" role="status">
          <span className="font-semibold text-accent">Last result:</span> <span>{snapshot.last_result}</span>
          {snapshot.last_result_cycle !== null && (
            <span className="text-muted"> (cycle {snapshot.last_result_cycle})</span>
          )}
        </div>
      )}

      <div className="card p-4">
        <div className="grid grid-cols-2 gap-2">
          {[snapshot.striker, snapshot.non_striker].map((batter, idx) => (
            <div key={batter.id} className="rounded-xl border border-line bg-card2 p-3">
              <p className="flex items-center gap-1.5 text-xs text-muted">
                <span>{idx === 0 ? 'Striker' : 'Non-striker'}</span>
                {idx === 0 && <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />}
              </p>
              <p className="mt-1 truncate text-sm font-semibold">{batter.name}</p>
              <p className="mt-0.5 text-lg font-bold tnum">
                {batter.runs}
                <span className="text-sm font-normal text-muted"> ({batter.balls})</span>
              </p>
              <p className="text-[11px] text-muted tnum">SR {batter.strike_rate.toFixed(1)}</p>
            </div>
          ))}
        </div>
        {snapshot.bowler && (
          <div className="mt-2 flex items-center justify-between rounded-xl border border-line bg-card2 px-3 py-2.5 text-sm">
            <div className="min-w-0">
              <p className="text-[11px] text-muted">Bowling</p>
              <p className="truncate font-semibold">{snapshot.bowler.name}</p>
            </div>
            <div className="text-right tnum">
              <p className="font-bold">
                {snapshot.bowler.overs}-{snapshot.bowler.runs}-{snapshot.bowler.wickets}
              </p>
              <p className="text-[11px] text-muted">Econ {snapshot.bowler.economy.toFixed(2)}</p>
            </div>
          </div>
        )}
        {snapshot.free_hit && (
          <p className="mt-2 rounded-lg bg-[#3A3220] px-3 py-1.5 text-xs font-semibold text-[#F2C14E]">
            Free hit: wickets are suppressed on this delivery.
          </p>
        )}
      </div>

      <div className="card p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold">This over</h2>
          <span className="text-xs text-muted">Over {snapshot.current_over}</span>
        </div>
        {snapshot.this_over.length === 0 ? (
          <p className="mt-2 text-sm text-muted">
            {snapshot.current_over > 20 ? 'Innings complete.' : 'No balls bowled in this over yet.'}
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {snapshot.this_over.map((ball) => (
              <BallChip key={ball.seq} ball={ball} />
            ))}
          </div>
        )}
      </div>

      <button type="button" className="btn-ghost w-full justify-between" onClick={onAsk}>
        <span className="flex items-center gap-2">
          <svg viewBox="0 0 24 24" className="h-4 w-4 text-ai" fill="currentColor" aria-hidden="true">
            <path d="M12 2l1.8 5.7L19.5 9l-5.7 1.8L12 16.5l-1.8-5.7L4.5 9l5.7-1.3L12 2zm6.5 12l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9.9-2.6z" />
          </svg>
          Ask the Match
        </span>
        <span className="text-xs text-muted">Score · stats · rate</span>
      </button>

      {summaries.map((s) => (
        <SummaryCard key={`${s.cycle}-${s.innings}`} summary={s} />
      ))}

      <div className="card px-4 py-2">
        <h2 className="py-2 text-sm font-bold">Ball by ball</h2>
        {inningsBalls.length === 0 ? (
          <EmptyState title="Waiting for the first ball." hint="The live feed starts as soon as a ball is bowled." />
        ) : (
          <ul>
            {inningsBalls.map((ball) => (
              <BallFeedItem key={ball.seq} ball={ball} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- scorecard */
function ScorecardPanel() {
  const { matchId, state } = useMatch();
  const snapshot = state.snapshot!;
  const [card, setCard] = useState<Scorecard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    apiClient
      .scorecard(matchId)
      .then((res) => {
        if (cancelled) return;
        setCard(res);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || 'Could not load the scorecard.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [matchId, snapshot.cycle, snapshot.innings, snapshot.score.overs, tick]);

  if (error && !card) return <ErrorState message={error} onRetry={() => setTick((t) => t + 1)} />;
  if (!card) {
    return (
      <div className="space-y-3" role="status" aria-label="Loading scorecard">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className="card p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-bold">
            {card.batting_team_name} · Innings {card.innings}
          </h2>
          <span className="text-lg font-extrabold tnum">
            {card.total.runs}/{card.total.wickets}
          </span>
        </div>
        <p className="text-xs text-muted tnum">
          {card.total.overs} overs · CRR {card.total.run_rate.toFixed(2)}
          {card.total.target !== null ? ` · Target ${card.total.target}` : ''}
          {card.total.required_rate !== null ? ` · Required ${card.total.required_rate.toFixed(2)}` : ''}
        </p>
      </div>

      <div className="card p-4">
        <h3 className="text-sm font-bold">Batting</h3>
        <div className="mt-2">
          <div className="grid grid-cols-[1fr_repeat(4,2rem)_3.2rem] items-center gap-1 border-b border-line pb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted sm:grid-cols-[1fr_repeat(4,2.5rem)_3.6rem]">
            <span>Batter</span>
            <span className="text-right">R</span>
            <span className="text-right">B</span>
            <span className="text-right">4s</span>
            <span className="text-right">6s</span>
            <span className="text-right">SR</span>
          </div>
          {card.batting.map((b) => (
            <div key={b.id} className="border-b border-line/50 py-2 last:border-b-0">
              <div className="grid grid-cols-[1fr_repeat(4,2rem)_3.2rem] items-baseline gap-1 text-sm sm:grid-cols-[1fr_repeat(4,2.5rem)_3.6rem]">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{b.name}</span>
                  <span className="block text-[11px] text-muted">{b.how_out}</span>
                </span>
                <span className="text-right font-semibold tnum">{b.runs}</span>
                <span className="text-right tnum">{b.balls}</span>
                <span className="text-right tnum">{b.fours}</span>
                <span className="text-right tnum">{b.sixes}</span>
                <span className="text-right text-xs tnum">{b.strike_rate.toFixed(1)}</span>
              </div>
            </div>
          ))}
          <div className="mt-2 flex items-center justify-between border-t border-line pt-2 text-sm">
            <span className="text-muted">Extras</span>
            <span className="font-semibold tnum">
              {card.extras.total} <span className="text-xs font-normal text-muted">(wd {card.extras.wides}, nb {card.extras.no_balls})</span>
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between text-sm font-bold">
            <span>Total</span>
            <span className="tnum">
              {card.total.runs}/{card.total.wickets} <span className="text-xs font-normal text-muted">({card.total.overs} ov)</span>
            </span>
          </div>
        </div>
        {card.yet_to_bat.length > 0 && (
          <p className="mt-3 text-xs text-muted">
            <span className="font-semibold text-fg/80">Yet to bat:</span> {card.yet_to_bat.map((p) => p.name).join(', ')}
          </p>
        )}
      </div>

      <div className="card p-4">
        <h3 className="text-sm font-bold">Bowling</h3>
        {card.bowling.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No balls bowled yet.</p>
        ) : (
          <div className="mt-2">
            <div className="grid grid-cols-[1fr_3rem_2.5rem_2rem_3rem] items-center gap-1 border-b border-line pb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted">
              <span>Bowler</span>
              <span className="text-right">O</span>
              <span className="text-right">R</span>
              <span className="text-right">W</span>
              <span className="text-right">Econ</span>
            </div>
            {card.bowling.map((b) => (
              <div key={b.id} className="grid grid-cols-[1fr_3rem_2.5rem_2rem_3rem] items-center gap-1 border-b border-line/50 py-2 text-sm last:border-b-0">
                <span className="truncate font-medium">{b.name}</span>
                <span className="text-right tnum">{b.overs}</span>
                <span className="text-right tnum">{b.runs}</span>
                <span className="text-right font-semibold tnum">{b.wickets}</span>
                <span className="text-right text-xs tnum">{b.economy.toFixed(2)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ commentary */
function CommentaryPanel() {
  const { state } = useMatch();
  const snapshot = state.snapshot!;
  const balls = useMemo(
    () =>
      state.balls
        .filter((b) => b.cycle === snapshot.cycle && b.innings === snapshot.innings)
        .slice(-60)
        .reverse(),
    [state.balls, snapshot.cycle, snapshot.innings],
  );
  if (balls.length === 0) {
    return <EmptyState title="No commentary yet." hint="Lines appear with every ball." />;
  }
  return (
    <div className="card px-4 py-2">
      <ul>
        {balls.map((ball) => (
          <BallFeedItem key={ball.seq} ball={ball} />
        ))}
      </ul>
    </div>
  );
}

/* --------------------------------------------------------------- predict */
function PredictPanel() {
  const { matchId, state, refreshSnapshot } = useMatch();
  const { user, token } = useAuth();
  const snapshot = state.snapshot!;
  const target = snapshot.predictionTarget;
  const [mine, setMine] = useState<Prediction[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState<Bucket | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryUntil, setRetryUntil] = useState<number | null>(null);
  const remaining = useRetryCountdown(retryUntil, () => {
    setRetryUntil(null);
    setError(null);
  });

  const loadMine = useCallback(async () => {
    if (!token) {
      setMine([]);
      return;
    }
    setLoading(true);
    try {
      const res = await apiClient.predictionsMe(matchId);
      setMine(res.predictions);
    } catch {
      // keep previous list; profile shows auth errors
    } finally {
      setLoading(false);
    }
  }, [matchId, token]);

  useEffect(() => {
    void loadMine();
  }, [loadMine, state.leaderboardVersion, target?.over, target?.innings, snapshot.cycle, snapshot.innings]);

  const current = mine.filter((p) => p.cycle === snapshot.cycle && p.innings === snapshot.innings);
  const submitted = target ? current.find((p) => p.over === target.over) : undefined;

  async function submit(bucket: Bucket) {
    if (!target || submitting) return;
    setError(null);
    setMessage(null);
    setSubmitting(bucket);
    try {
      await apiClient.predict(matchId, target.innings, target.over, bucket);
      setMessage(`Locked in: over ${target.over} → ${bucket}`);
      await loadMine();
      void refreshSnapshot();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          setError('Too many attempts. Please wait.');
          setRetryUntil(Date.now() + (err.retryAfter ?? 5) * 1000);
        } else {
          setError(err.message);
        }
        if (err.status === 409) {
          await loadMine();
          void refreshSnapshot();
        }
      } else {
        setError('Could not submit your prediction. Try again.');
      }
    } finally {
      setSubmitting(null);
    }
  }

  return (
    <div className="card p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold">Predict the next over</h2>
          <p className="mt-0.5 text-xs text-muted">Free points only. Exact +10 · adjacent +3 · else 0.</p>
        </div>
        <span className="rounded-lg bg-accent/15 p-2 text-accent" aria-hidden="true">
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path d="M4 19V9M10 19V5M16 19v-7M22 19H2" strokeLinecap="round" />
          </svg>
        </span>
      </div>

      {target ? (
        <div className="mt-3 rounded-xl border border-line bg-card2 p-3.5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] uppercase tracking-wide text-muted">Next over</p>
              <p className="text-2xl font-extrabold tnum">Over {target.over}</p>
            </div>
            <span className="text-xs text-muted">Innings {target.innings}</span>
          </div>
          <p className="mt-1 text-xs text-muted">How many runs will be scored in this over? Extras count.</p>

          {!user ? (
            <div className="mt-3">
              <LoginGate message="Log in to predict the next over." />
            </div>
          ) : submitted ? (
            <div className="mt-3 rounded-xl border border-accent/40 bg-accent/10 p-3">
              <p className="text-sm font-semibold text-accent">Prediction submitted</p>
              <p className="mt-1 text-sm tnum">
                Over {submitted.over} · <span className="font-bold">{submitted.bucket}</span> runs
              </p>
              <p className="mt-1 text-[11px] text-muted">
                Locks on the first delivery of over {submitted.over}.
              </p>
            </div>
          ) : (
            <>
              <div className="mt-3 grid grid-cols-3 gap-2" role="group" aria-label="Runs bucket">
                {BUCKETS.map((bucket) => (
                  <button
                    key={bucket}
                    type="button"
                    className="btn-ghost !px-2 text-base font-bold tnum hover:border-accent"
                    disabled={submitting !== null || remaining > 0}
                    onClick={() => void submit(bucket)}
                  >
                    {submitting === bucket ? '…' : bucket}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-muted">
                {submitting ? 'Submitting…' : 'Runs in the next over: 0–5, 6–10, or 11+.'}
              </p>
              {remaining > 0 && <p className="mt-1 text-xs text-[#F2C14E]">Try again in {remaining}s.</p>}
              {error && (
                <p className="mt-2 text-xs text-[#FFB4B6]" role="alert">
                  {error}
                </p>
              )}
              {message && (
                <p className="mt-2 text-xs text-accent" role="status">
                  {message}
                </p>
              )}
            </>
          )}
        </div>
      ) : (
        <p className="mt-3 rounded-xl border border-line bg-card2 p-3 text-sm text-muted">
          {snapshot.innings === 2 && snapshot.score.overs === '20.0'
            ? 'Innings complete. The next over opens when the new innings starts.'
            : 'No over is open for predictions right now.'}
        </p>
      )}

      {user && current.some((p) => p.over !== target?.over) && (
        <div className="mt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Your predictions this innings</h3>
          <div className="mt-1">
            {loading && current.length === 0 ? (
              <Skeleton className="h-16 w-full" />
            ) : (
              <PredictionHistoryList history={current.filter((p) => p.over !== target?.over).slice(0, 6)} />
            )}
          </div>
        </div>
      )}
      {!user && (
        <p className="mt-3 text-[11px] text-muted">
          <Link to="/login?next=%2Fmatch%2Fdemo%3Ftab%3Dpredict" className="font-semibold text-accent hover:underline">
            Log in
          </Link>{' '}
          to save your predictions and earn points.
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ chat */
function ChatPanel({ compact = false }: { compact?: boolean }) {
  const { matchId, state, appendChat } = useMatch();
  const { user } = useAuth();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryUntil, setRetryUntil] = useState<number | null>(null);
  const remaining = useRetryCountdown(retryUntil, () => {
    setRetryUntil(null);
    setError(null);
  });
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [state.chat.length]);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || busy || !user) return;
    if (trimmed.length > 200) {
      setError('Message must be 1 to 200 characters.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.postChat(matchId, trimmed);
      appendChat({ id: res.id, name: res.name, text: res.text, at: res.at, user_id: res.user_id });
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          setError('Too many messages.');
          setRetryUntil(Date.now() + (err.retryAfter ?? 10) * 1000);
        } else if (err.status === 401) {
          setError('Session expired. Log in again to chat.');
        } else {
          setError(err.message);
        }
      } else {
        setError('Could not send your message. Try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card flex flex-col p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold">Fan Chat</h2>
        {state.online !== null && (
          <span className="inline-flex items-center gap-1.5 text-xs text-muted" aria-live="polite">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
            {state.online} online
          </span>
        )}
      </div>

      <div
        ref={listRef}
        className={`mt-3 space-y-2.5 overflow-y-auto rounded-xl border border-line bg-card2 p-3 ${compact ? 'h-56' : 'max-h-80 min-h-[180px]'}`}
        aria-label="Chat messages"
        role="log"
      >
        {state.chat.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">No messages yet. Say hello.</p>
        ) : (
          state.chat.map((m: ChatMessage) => (
            <div key={m.id} className={`flex gap-2.5 ${m.user_id && m.user_id === user?.id ? 'justify-end' : ''}`}>
              {!(m.user_id && m.user_id === user?.id) && (
                <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1B2E28] text-[10px] font-bold text-accent">
                  {m.name.slice(0, 2).toUpperCase()}
                </span>
              )}
              <div className={`max-w-[80%] rounded-2xl px-3 py-2 ${m.user_id && m.user_id === user?.id ? 'bg-accent/15' : 'bg-[#152520]'}`}>
                <div className="flex items-center gap-2 text-[11px] text-muted">
                  <span className="font-semibold text-fg/90">{m.name}</span>
                  <span className="tnum">{formatTime(m.at)}</span>
                </div>
                <p className="mt-0.5 break-words text-sm">{m.text}</p>
              </div>
            </div>
          ))
        )}
      </div>

      {!user ? (
        <div className="mt-3">
          <LoginGate message="Log in to join the chat." />
        </div>
      ) : (
        <form className="mt-3" onSubmit={submit}>
          <div className="flex items-center gap-2">
            <input
              className="input flex-1"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={200}
              placeholder="Type a message…"
              aria-label="Chat message"
              autoComplete="off"
              disabled={busy || remaining > 0}
            />
            <button
              type="submit"
              className="btn-primary !min-w-[44px] !px-3"
              disabled={busy || remaining > 0 || text.trim().length === 0}
              aria-label="Send message"
            >
              {busy ? (
                '…'
              ) : (
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                  <path d="M4 12l16-8-6 16-3-6-7-2z" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </button>
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px]">
            <span className="text-muted">
              {remaining > 0
                ? `Too many messages. Try again in ${remaining}s.`
                : 'Keep it friendly. Messages are moderated.'}
            </span>
            <span className="tnum text-muted" aria-live="polite">
              {text.length}/200
            </span>
          </div>
          {error && (
            <p className="mt-1 text-xs text-[#FFB4B6]" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------- ask */
const SUGGESTED_QUESTIONS = [
  "What's the score?",
  'Who is the top scorer?',
  'What is the required rate?',
  'How many sixes?',
  'Last over?',
];

function AskSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { matchId } = useMatch();
  const { user } = useAuth();
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryUntil, setRetryUntil] = useState<number | null>(null);
  const [listening, setListening] = useState(false);
  const remaining = useRetryCountdown(retryUntil, () => {
    setRetryUntil(null);
    setError(null);
  });
  const recognitionRef = useRef<any>(null);

  const speechSupported = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const w = window as any;
    return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
  }, []);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // ignore
      }
    };
  }, []);

  async function ask(q: string) {
    const trimmed = q.trim();
    if (!trimmed || busy || !user) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.ask(matchId, trimmed);
      setAnswer(res.answer);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          setError('Too many questions.');
          setRetryUntil(Date.now() + (err.retryAfter ?? 60) * 1000);
        } else if (err.status === 401) {
          setError('Session expired. Log in again to ask.');
        } else {
          setError(err.message);
        }
      } else {
        setError('Could not get an answer. Try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  function toggleVoice() {
    if (!speechSupported) return;
    if (listening) {
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }
    const w = window as any;
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    const rec = new SR();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event: any) => {
      const transcript = String(event.results?.[0]?.[0]?.transcript || '').trim();
      if (transcript) {
        setQuestion(transcript.slice(0, 300));
        void ask(transcript);
      }
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => {
      setListening(false);
      setError('Voice input failed. Type your question instead.');
    };
    recognitionRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Ask the Match">
      {!user ? (
        <LoginGate message="Log in to ask questions about the match." />
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {SUGGESTED_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                className="rounded-full border border-line bg-card2 px-3 py-1.5 text-xs text-fg hover:border-accent/50"
                onClick={() => {
                  setQuestion(q);
                  setAnswer(null);
                  void ask(q);
                }}
                disabled={busy}
              >
                {q}
              </button>
            ))}
          </div>
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(question);
            }}
          >
            <input
              className="input flex-1"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              maxLength={300}
              placeholder="Ask about the score, players, overs…"
              aria-label="Your question"
              disabled={busy || remaining > 0}
            />
            {speechSupported && (
              <button
                type="button"
                className={`btn-ghost !px-3 ${listening ? 'border-accent text-accent' : ''}`}
                onClick={toggleVoice}
                aria-label={listening ? 'Stop voice input' : 'Ask by voice'}
                aria-pressed={listening}
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <rect x="9" y="3" width="6" height="11" rx="3" />
                  <path d="M5 11a7 7 0 0 0 14 0M12 18v3" strokeLinecap="round" />
                </svg>
              </button>
            )}
            <button type="submit" className="btn-primary !px-4" disabled={busy || remaining > 0 || question.trim().length === 0}>
              {busy ? '…' : 'Ask'}
            </button>
          </form>
          {remaining > 0 && <p className="text-xs text-[#F2C14E]">Limit reached. Try again in {remaining}s.</p>}
          {error && (
            <p className="text-xs text-[#FFB4B6]" role="alert">
              {error}
            </p>
          )}
          {answer && (
            <div className="rounded-xl border border-ai/30 bg-aibg/60 p-3.5" role="status" aria-live="polite">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#C4B5FD]">
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
                  <path d="M12 2l1.8 5.7L19.5 9l-5.7 1.8L12 16.5l-1.8-5.7L4.5 9l5.7-1.3L12 2z" />
                </svg>
                Match answer
              </div>
              <p className="mt-1.5 text-sm leading-relaxed">{answer}</p>
              <p className="mt-2 text-[10px] text-muted">Numbers come from live match data, not from the AI model.</p>
            </div>
          )}
          <p className="text-[11px] text-muted">10 questions per minute. Answers use the current innings only.</p>
        </div>
      )}
    </Sheet>
  );
}

/* ----------------------------------------------------------- leaderboard */
function LeaderboardRail() {
  const { state } = useMatch();
  const { user } = useAuth();
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold">Leaderboard</h2>
        <Link to="/leaderboard" className="text-xs font-semibold text-accent hover:underline">
          Full board
        </Link>
      </div>
      <p className="mt-0.5 text-[11px] text-muted">All-time points · free to play</p>
      <div className="mt-2">
        {state.leaderboard === null ? (
          <div className="space-y-2" aria-hidden="true">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (
          <LeaderboardList entries={state.leaderboard.slice(0, 5)} currentUserId={user?.id} />
        )}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- match page */
function AdminSimulateButton() {
  const { matchId, refreshSnapshot } = useMatch();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (!user || user.role !== 'admin') return null;
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        className="btn-ghost !min-h-[40px] !px-3 text-xs"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setMsg(null);
          try {
            await apiClient.simulate(matchId);
            setMsg('Extra ball bowled.');
            await refreshSnapshot();
          } catch (err) {
            setMsg((err as any)?.message || 'Simulate failed.');
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? 'Simulating…' : 'Simulate ball'}
      </button>
      {msg && (
        <span className="text-[11px] text-muted" role="status">
          {msg}
        </span>
      )}
    </div>
  );
}

function MatchScreen() {
  const { matchId, state, status, error, stale, retry } = useMatch();
  const snapshot = state.snapshot;
  const isDesktop = useIsDesktop();
  const [params, setParams] = useSearchParams();
  const [askOpen, setAskOpen] = useState(false);
  const rawTab = params.get('tab') as TabKey | null;
  const tabs = isDesktop ? ALL_TABS.filter((t) => DESKTOP_TABS.includes(t.key)) : ALL_TABS;
  const activeTab: TabKey = tabs.some((t) => t.key === rawTab) ? (rawTab as TabKey) : 'live';

  function selectTab(key: TabKey) {
    const next = new URLSearchParams(params);
    if (key === 'live') next.delete('tab');
    else next.set('tab', key);
    setParams(next, { replace: true });
  }

  if (error && !snapshot) {
    return (
      <PageShell wide>
        <div className="mb-3">
          <Link to="/" className="text-sm text-muted hover:text-fg">
            ← Back to home
          </Link>
        </div>
        <ErrorState message={error} onRetry={retry} />
      </PageShell>
    );
  }
  if (!snapshot) {
    return (
      <PageShell wide>
        <div className="mb-3 flex items-center justify-between">
          <span className="text-sm text-muted">Match</span>
          <MachineBadge status={status} />
        </div>
        <ScoreSkeleton />
      </PageShell>
    );
  }

  return (
    <PageShell wide>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Link to="/" className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-line text-muted hover:text-fg" aria-label="Back to home">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-base font-extrabold tracking-tight sm:text-lg">{snapshot.title}</h1>
            <p className="text-[11px] text-muted">Live demo match · always on</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <MachineBadge status={status} />
          <AdminSimulateButton />
        </div>
      </div>

      {status !== 'live' && (
        <div className="mb-3 rounded-xl border border-[#5A4A24] bg-[#2A2312] px-3.5 py-2.5 text-xs text-[#F2C14E]" role="status" aria-live="polite">
          {status === 'offline' || stale
            ? 'You are offline. Showing the last saved score.'
            : status === 'reconnecting'
              ? 'Connection lost. Reconnecting and catching up…'
              : status === 'catching_up'
                ? 'Catching up on missed balls…'
                : 'Connecting to the live match…'}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0">
          <div className="sticky top-14 z-20 bg-bg/95 pt-1 pb-2 backdrop-blur-sm lg:top-16">
            <ScoreStrip snapshot={snapshot} status={status} />
          </div>

          <div className="mt-3 overflow-hidden rounded-xl border border-line bg-card" role="tablist" aria-label="Match sections">
            <div className="flex">
              {tabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  id={`tab-${tab.key}`}
                  aria-selected={activeTab === tab.key}
                  aria-controls={`panel-${tab.key}`}
                  className={`tab-btn ${
                    activeTab === tab.key ? 'text-accent' : 'text-muted hover:text-fg'
                  }`}
                  onClick={() => selectTab(tab.key)}
                >
                  {tab.label}
                  {activeTab === tab.key && (
                    <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-accent" aria-hidden="true" />
                  )}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3" id={`panel-${activeTab}`} role="tabpanel" aria-labelledby={`tab-${activeTab}`}>
            {activeTab === 'live' && <LivePanel onAsk={() => setAskOpen(true)} />}
            {activeTab === 'scorecard' && <ScorecardPanel />}
            {activeTab === 'commentary' && <CommentaryPanel />}
            {!isDesktop && activeTab === 'predict' && <PredictPanel />}
            {!isDesktop && activeTab === 'chat' && <ChatPanel />}
          </div>
        </div>

        {isDesktop && (
          <aside className="space-y-4" aria-label="Predict, leaderboard and chat">
            <PredictPanel />
            <LeaderboardRail />
            <ChatPanel compact />
          </aside>
        )}
      </div>

      <AskSheet open={askOpen} onClose={() => setAskOpen(false)} />
      {!isDesktop && (
        <p className="mt-5 text-center text-[11px] text-muted">
          {matchId === 'demo' ? 'Fictional teams and players. Free points only.' : ''}
        </p>
      )}
    </PageShell>
  );
}

export default function MatchPage() {
  const { matchId } = useParams<{ matchId: string }>();
  if (!matchId) {
    return (
      <PageShell>
        <ErrorState message="Match not found." />
      </PageShell>
    );
  }
  return (
    <MatchProvider matchId={matchId}>
      <MatchScreen />
    </MatchProvider>
  );
}
