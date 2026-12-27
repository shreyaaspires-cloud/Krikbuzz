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
import { BUCKETS, formatTime, initials, predictionStateInfo } from '../utils';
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
  const thisOverRuns = useMemo(
    () => snapshot.this_over.reduce((sum, b) => sum + (b.runs || 0), 0),
    [snapshot.this_over],
  );
  const newestSeq = snapshot.this_over[snapshot.this_over.length - 1]?.seq;
  const summaries = state.summaries.filter((s) => s.cycle === snapshot.cycle || s.cycle === snapshot.cycle - 1);

  return (
    <div className="space-y-3">
      {snapshot.last_result && (
        <div className="rounded-2xl border border-accent/30 bg-accent/10 px-4 py-2.5 text-xs sm:text-sm" role="status">
          <span className="font-semibold text-accent">Last result:</span>{' '}
          <span className="text-fg">{snapshot.last_result}</span>
          {snapshot.last_result_cycle !== null && (
            <span className="text-muted"> (cycle {snapshot.last_result_cycle})</span>
          )}
        </div>
      )}

      {/* Crease card: active batters & current bowler */}
      <section className="card overflow-hidden" aria-label="Current batsmen and bowler">
        <div className="overflow-x-auto no-scrollbar">
          <table className="w-full min-w-[290px] text-left text-sm">
            <thead>
              <tr className="border-b border-line text-[10px] font-semibold uppercase tracking-[0.07em] text-muted">
                <th className="px-3.5 py-2 font-semibold sm:px-4">Batter</th>
                <th className="px-2 py-2 text-right font-semibold">R</th>
                <th className="px-2 py-2 text-right font-semibold">B</th>
                <th className="hidden px-2 py-2 text-right font-semibold sm:table-cell">4s</th>
                <th className="hidden px-2 py-2 text-right font-semibold sm:table-cell">6s</th>
                <th className="px-3.5 py-2 text-right font-semibold sm:px-4">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {[snapshot.striker, snapshot.non_striker].map((batter, idx) => (
                <tr key={batter.id} className={idx === 0 ? 'bg-accent/[0.04]' : ''}>
                  <td className="px-3.5 py-2.5 sm:px-4">
                    <span className="flex items-center gap-1.5 font-semibold text-fg">
                      <span className="truncate">{batter.name}</span>
                      {idx === 0 && (
                        <span
                          className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                          title="On strike"
                          aria-label="On strike"
                        />
                      )}
                    </span>
                  </td>
                  <td className="px-2 py-2.5 text-right font-extrabold text-fg tnum">{batter.runs}</td>
                  <td className="px-2 py-2.5 text-right text-muted tnum">{batter.balls}</td>
                  <td className="hidden px-2 py-2.5 text-right text-muted tnum sm:table-cell">{batter.fours}</td>
                  <td className="hidden px-2 py-2.5 text-right text-muted tnum sm:table-cell">{batter.sixes}</td>
                  <td className="px-3.5 py-2.5 text-right text-xs text-muted tnum sm:px-4">
                    {batter.strike_rate.toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {snapshot.bowler && (
          <div className="flex items-center justify-between gap-3 border-t border-line bg-card2 px-3.5 py-2.5 text-sm sm:px-4">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.07em] text-muted">Bowling</p>
              <p className="truncate font-semibold text-fg">{snapshot.bowler.name}</p>
            </div>
            <div className="flex shrink-0 items-center gap-3 text-right tnum sm:gap-4">
              <div>
                <p className="text-[10px] text-muted">O-R-W</p>
                <p className="text-sm font-bold text-fg">
                  {snapshot.bowler.overs}-{snapshot.bowler.runs}-{snapshot.bowler.wickets}
                </p>
              </div>
              <div className="border-l border-line pl-3">
                <p className="text-[10px] text-muted">Econ</p>
                <p className="text-sm font-semibold text-muted">{snapshot.bowler.economy.toFixed(2)}</p>
              </div>
            </div>
          </div>
        )}

        {snapshot.free_hit && (
          <div className="border-t border-warn/30 bg-warnbg px-3.5 py-2 text-xs font-semibold text-warn sm:px-4" role="status">
            Free hit active — wickets are suppressed on this delivery.
          </div>
        )}
      </section>

      {/* Current over strip */}
      <section className="card px-3.5 py-3 sm:px-4" aria-label="Current over">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-bold uppercase tracking-[0.07em] text-fg">This over</h2>
            <span className="rounded-md border border-line bg-card2 px-1.5 py-0.5 text-[10px] font-semibold text-muted tnum">
              Ov {snapshot.current_over}
            </span>
          </div>
          {snapshot.this_over.length > 0 && (
            <span className="text-xs text-muted tnum">
              <span className="font-semibold text-fg">{thisOverRuns}</span> run{thisOverRuns === 1 ? '' : 's'}
            </span>
          )}
        </div>
        {snapshot.this_over.length === 0 ? (
          <p className="mt-2.5 text-xs text-muted">
            {snapshot.current_over > 20 ? 'Innings complete.' : 'Waiting for the first delivery of this over.'}
          </p>
        ) : (
          <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            {snapshot.this_over.map((ball) => (
              <BallChip key={ball.seq} ball={ball} animate={ball.seq === newestSeq} />
            ))}
          </div>
        )}
      </section>

      {/* Ask the Match entry point */}
      <button type="button" className="btn-ai w-full justify-between px-4" onClick={onAsk}>
        <span className="flex items-center gap-2.5">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-ai/25 text-aitext" aria-hidden="true">
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor">
              <path d="M12 2l1.8 5.7L19.5 9l-5.7 1.8L12 16.5l-1.8-5.7L4.5 9l5.7-1.3L12 2zm6.5 12l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9.9-2.6z" />
            </svg>
          </span>
          <span className="font-semibold text-fg">Ask the Match</span>
        </span>
        <span className="text-xs text-aitext">Score · stats · rates</span>
      </button>

      {summaries.map((s) => (
        <SummaryCard key={`${s.cycle}-${s.innings}`} summary={s} />
      ))}

      {/* Recent deliveries */}
      <section className="card overflow-hidden" aria-label="Ball by ball feed">
        <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5 sm:px-4">
          <h2 className="text-sm font-bold text-fg">Recent deliveries</h2>
          <span className="text-[11px] text-muted tnum">
            {inningsBalls.length} ball{inningsBalls.length === 1 ? '' : 's'}
          </span>
        </div>
        {inningsBalls.length === 0 ? (
          <div className="p-4">
            <EmptyState title="Waiting for the first ball." hint="The live feed updates automatically on every delivery." />
          </div>
        ) : (
          <ul>
            {inningsBalls.map((ball) => (
              <BallFeedItem key={ball.seq} ball={ball} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------- scorecard */
function ScorecardPanel() {
  const { matchId, state } = useMatch();
  const snapshot = state.snapshot!;
  const [card, setCard] = useState<Scorecard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [tick, setTick] = useState(0);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRefreshing(true);
    const cacheKey = `/__kb_scorecard/${encodeURIComponent(matchId)}`;
    apiClient
      .scorecard(matchId)
      .then(async (res) => {
        if (cancelled) return;
        setCard(res);
        setError(null);
        setSavedAt(null);
        // Public scorecard only: saved for offline reading. Never chat, profile or tokens.
        try {
          if ('caches' in window) {
            const cache = await caches.open('kb-scorecard-v1');
            await cache.put(
              cacheKey,
              new Response(JSON.stringify({ savedAt: new Date().toISOString(), card: res }), {
                headers: { 'Content-Type': 'application/json' },
              }),
            );
          }
        } catch {
          // storage unavailable
        }
      })
      .catch(async (err) => {
        if (cancelled) return;
        try {
          if ('caches' in window) {
            const cache = await caches.open('kb-scorecard-v1');
            const hit = await cache.match(cacheKey);
            if (hit) {
              const saved = await hit.json();
              if (!cancelled && saved?.card) {
                setCard(saved.card as Scorecard);
                setSavedAt(typeof saved.savedAt === 'string' ? saved.savedAt : new Date().toISOString());
                setError(null);
                return;
              }
            }
          }
        } catch {
          // fall through to error
        }
        if (!cancelled) setError(err?.message || 'Could not load the scorecard.');
      })
      .finally(() => {
        if (!cancelled) setRefreshing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [matchId, snapshot.cycle, snapshot.innings, snapshot.score.balls, snapshot.score.runs, tick]);

  if (error && !card) return <ErrorState message={error} onRetry={() => setTick((t) => t + 1)} />;
  if (!card) {
    return (
      <div className="space-y-3" role="status" aria-label="Loading scorecard">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-52 w-full" />
        <Skeleton className="h-36 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {savedAt && !error && (
        <div className="rounded-xl border border-warn/35 bg-warnbg px-3.5 py-2 text-xs text-warn" role="status">
          Offline · showing the scorecard saved at {formatTime(savedAt)}. It may be out of date.
        </div>
      )}
      {error && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-wicket/30 bg-wicketbg/50 px-3.5 py-2 text-xs text-[#FFB4B6]" role="alert">
          <span>{error}</span>
          <button type="button" className="!min-h-[36px] shrink-0 font-semibold text-fg underline" onClick={() => setTick((t) => t + 1)}>
            Retry
          </button>
        </div>
      )}

      <section className="card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-fg">
              {card.batting_team_name} · Innings {card.innings}
            </h2>
            <p className="mt-0.5 text-xs text-muted tnum">
              {card.total.overs} ov · CRR {card.total.run_rate.toFixed(2)}
              {card.total.target !== null ? ` · Target ${card.total.target}` : ''}
              {card.total.required_rate !== null ? ` · RRR ${card.total.required_rate.toFixed(2)}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {refreshing && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" title="Updating" aria-hidden="true" />}
            <span className="score-display text-2xl">
              {card.total.runs}/{card.total.wickets}
            </span>
          </div>
        </div>
      </section>

      <section className="card overflow-hidden" aria-label="Batting scorecard">
        <div className="border-b border-line px-4 py-2.5">
          <h3 className="text-sm font-bold text-fg">Batting</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[350px] text-left text-sm">
            <thead>
              <tr className="border-b border-line text-[10px] font-semibold uppercase tracking-[0.07em] text-muted">
                <th className="px-4 py-2 font-semibold">Batter</th>
                <th className="px-2 py-2 text-right font-semibold">R</th>
                <th className="px-2 py-2 text-right font-semibold">B</th>
                <th className="px-2 py-2 text-right font-semibold">4s</th>
                <th className="px-2 py-2 text-right font-semibold">6s</th>
                <th className="px-4 py-2 text-right font-semibold">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {card.batting.map((b) => {
                const onStrike = b.id === snapshot.striker.id && !b.out;
                return (
                  <tr key={b.id} className={onStrike ? 'bg-accent/[0.04]' : ''}>
                    <td className="px-4 py-2.5">
                      <span className="block font-medium text-fg">
                        {b.name}
                        {!b.out && onStrike && <span className="ml-1 text-accent" aria-label="On strike">*</span>}
                      </span>
                      <span className={`block text-[11px] ${b.out ? 'text-muted' : 'text-accent/85'}`}>
                        {b.how_out}
                      </span>
                    </td>
                    <td className="px-2 py-2.5 text-right font-bold text-fg tnum">{b.runs}</td>
                    <td className="px-2 py-2.5 text-right text-muted tnum">{b.balls}</td>
                    <td className="px-2 py-2.5 text-right text-muted tnum">{b.fours}</td>
                    <td className="px-2 py-2.5 text-right text-muted tnum">{b.sixes}</td>
                    <td className="px-4 py-2.5 text-right text-xs text-muted tnum">{b.strike_rate.toFixed(1)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="space-y-1.5 border-t border-line bg-card2 px-4 py-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Extras</span>
            <span className="font-semibold text-fg tnum">
              {card.extras.total}{' '}
              <span className="text-xs font-normal text-muted">
                (wd {card.extras.wides}, nb {card.extras.no_balls})
              </span>
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 font-bold text-fg">
            <span>Total</span>
            <span className="tnum">
              {card.total.runs}/{card.total.wickets}{' '}
              <span className="text-xs font-normal text-muted">({card.total.overs} ov)</span>
            </span>
          </div>
          {card.yet_to_bat.length > 0 && (
            <p className="border-t border-line/60 pt-2 text-xs leading-relaxed text-muted">
              <span className="font-semibold text-fg/85">Yet to bat:</span>{' '}
              {card.yet_to_bat.map((p) => p.name).join(', ')}
            </p>
          )}
        </div>
      </section>

      <section className="card overflow-hidden" aria-label="Bowling scorecard">
        <div className="border-b border-line px-4 py-2.5">
          <h3 className="text-sm font-bold text-fg">Bowling</h3>
        </div>
        {card.bowling.length === 0 ? (
          <p className="p-4 text-sm text-muted">No balls bowled yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[310px] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-[10px] font-semibold uppercase tracking-[0.07em] text-muted">
                  <th className="px-4 py-2 font-semibold">Bowler</th>
                  <th className="px-2 py-2 text-right font-semibold">O</th>
                  <th className="px-2 py-2 text-right font-semibold">R</th>
                  <th className="px-2 py-2 text-right font-semibold">W</th>
                  <th className="px-4 py-2 text-right font-semibold">Econ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {card.bowling.map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-2.5 font-medium text-fg">{b.name}</td>
                    <td className="px-2 py-2.5 text-right text-muted tnum">{b.overs}</td>
                    <td className="px-2 py-2.5 text-right text-muted tnum">{b.runs}</td>
                    <td className="px-2 py-2.5 text-right font-bold text-fg tnum">{b.wickets}</td>
                    <td className="px-4 py-2.5 text-right text-xs text-muted tnum">{b.economy.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------ commentary */
function CommentaryPanel() {
  const { state } = useMatch();
  const snapshot = state.snapshot!;
  const [filter, setFilter] = useState<'all' | 'key'>('all');
  const allBalls = useMemo(
    () =>
      state.balls
        .filter((b) => b.cycle === snapshot.cycle && b.innings === snapshot.innings)
        .slice(-60)
        .reverse(),
    [state.balls, snapshot.cycle, snapshot.innings],
  );
  const aiCount = useMemo(
    () => allBalls.filter((b) => b.commentary_status === 'ai').length,
    [allBalls],
  );
  const balls = useMemo(
    () => (filter === 'key' ? allBalls.filter((b) => b.wicket || b.runs_bat === 4 || b.runs_bat === 6) : allBalls),
    [allBalls, filter],
  );

  if (allBalls.length === 0) {
    return <EmptyState title="No commentary yet." hint="Lines appear as soon as the first ball is bowled." />;
  }

  return (
    <section className="card overflow-hidden" aria-label="Ball commentary">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3.5 py-2.5 sm:px-4">
        <div>
          <h2 className="text-sm font-bold text-fg">Commentary</h2>
          <p className="text-[11px] text-muted tnum">
            Innings {snapshot.innings} · {allBalls.length} deliveries
            {aiCount > 0 ? ` · ${aiCount} AI` : ' · Fact-based feed'}
          </p>
        </div>
        <div className="inline-flex rounded-lg border border-line bg-card2 p-0.5" role="group" aria-label="Filter commentary">
          {(
            [
              { key: 'all', label: 'All' },
              { key: 'key', label: '4s · 6s · W' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.key}
              type="button"
              className={`!min-h-[34px] rounded-md px-2.5 text-xs font-semibold transition-colors ${
                filter === opt.key ? 'bg-elevated text-fg' : 'text-muted hover:text-fg'
              }`}
              onClick={() => setFilter(opt.key)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {balls.length === 0 ? (
        <div className="p-4">
          <EmptyState title="No boundaries or wickets in recent deliveries." hint="Switch to All to see every ball." />
        </div>
      ) : (
        <ul>
          {balls.map((ball) => (
            <BallFeedItem key={ball.seq} ball={ball} />
          ))}
        </ul>
      )}
    </section>
  );
}

/* --------------------------------------------------------------- predict */
function bucketSubtitle(bucket: Bucket): string {
  if (bucket === '0-5') return 'Low';
  if (bucket === '6-10') return 'Par';
  return 'Big over';
}

function PredictPanel() {
  const { matchId, state, refreshSnapshot } = useMatch();
  const { user, token } = useAuth();
  const snapshot = state.snapshot!;
  const target = snapshot.predictionTarget;
  const [mine, setMine] = useState<Prediction[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Bucket | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryUntil, setRetryUntil] = useState<number | null>(null);
  const remaining = useRetryCountdown(retryUntil, () => {
    setRetryUntil(null);
    setError(null);
  });

  // Reset pending selection when target over advances.
  useEffect(() => {
    setSelected(null);
    setMessage(null);
    setError(null);
  }, [target?.innings, target?.over, snapshot.cycle]);

  const loadMine = useCallback(async () => {
    if (!token) {
      setMine([]);
      setLoadError(null);
      return;
    }
    setLoading(true);
    try {
      const res = await apiClient.predictionsMe(matchId);
      setMine(res.predictions);
      setLoadError(null);
    } catch (err) {
      setLoadError((err as any)?.message || 'Could not load your predictions.');
    } finally {
      setLoading(false);
    }
  }, [matchId, token]);

  useEffect(() => {
    void loadMine();
  }, [loadMine, state.leaderboardVersion, target?.over, target?.innings, snapshot.cycle, snapshot.innings]);

  const current = mine.filter((p) => p.cycle === snapshot.cycle && p.innings === snapshot.innings);
  const submitted = target ? current.find((p) => p.over === target.over) : undefined;
  const activeOverPrediction = current.find(
    (p) => p.over === snapshot.current_over && (p.status === 'pending' || p.over_state === 'started'),
  );
  const latestScored = current.find((p) => p.status === 'scored' || p.status === 'void');

  async function submit() {
    if (!target || !selected || submitting || remaining > 0) return;
    setError(null);
    setMessage(null);
    setSubmitting(true);
    try {
      await apiClient.predict(matchId, target.innings, target.over, selected);
      setMessage(`Prediction saved: Over ${target.over} → ${selected.replace('-', '–')} runs.`);
      setSelected(null);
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
      setSubmitting(false);
    }
  }

  return (
    <section className="card p-4" aria-label="Predict the next over">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-fg">Predict the next over</h2>
          <p className="mt-0.5 text-xs text-muted">Free points · Exact +10 · Adjacent +3 · Else 0</p>
        </div>
        {target ? (
          <span className="badge shrink-0 border-accent/30 bg-accent/12 text-accent">Open</span>
        ) : (
          <span className="badge shrink-0 border-line bg-elevated text-muted">Locked</span>
        )}
      </div>

      {loadError && user && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-wicket/30 bg-wicketbg/50 px-3 py-2 text-xs text-[#FFB4B6]" role="alert">
          <span>{loadError}</span>
          <button type="button" className="!min-h-[32px] font-semibold text-fg underline" onClick={() => void loadMine()}>
            Retry
          </button>
        </div>
      )}

      {activeOverPrediction && (
        <div className="mt-3 rounded-xl border border-warn/35 bg-warnbg px-3.5 py-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-warn">Over {activeOverPrediction.over} · Locked</span>
            <span className="font-bold text-fg tnum">{activeOverPrediction.bucket.replace('-', '–')} runs</span>
          </div>
          <p className="mt-0.5 text-muted">Waiting for the over to finish for scoring.</p>
        </div>
      )}

      {!activeOverPrediction && latestScored && (
        (() => {
          const info = predictionStateInfo(latestScored);
          return (
            <div className={`mt-3 flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${info.className}`}>
              <div className="min-w-0">
                <p className="font-semibold">{info.label}</p>
                <p className="mt-0.5 opacity-85 tnum">
                  Over {latestScored.over}: picked {latestScored.bucket.replace('-', '–')}
                  {latestScored.status === 'scored' && latestScored.over_runs !== null
                    ? ` · Actual ${latestScored.over_runs} run${latestScored.over_runs === 1 ? '' : 's'}`
                    : ''}
                </p>
              </div>
              {latestScored.status === 'scored' && latestScored.points !== null && (
                <span className="shrink-0 text-sm font-extrabold tnum">+{latestScored.points}</span>
              )}
            </div>
          );
        })()
      )}

      {target ? (
        <div className="mt-3 rounded-xl border border-line bg-card2 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="section-label">Target over</p>
              <p className="mt-0.5 text-2xl font-extrabold tracking-tight text-fg tnum">Over {target.over}</p>
            </div>
            <div className="text-right">
              <span className="inline-flex rounded-md border border-line bg-card px-2 py-0.5 text-[11px] font-semibold text-muted tnum">
                Innings {target.innings}
              </span>
              <p className="mt-1 text-[10px] text-muted">Currently over {snapshot.current_over}</p>
            </div>
          </div>

          <p className="mt-2 text-xs text-muted">How many runs (including extras) will be scored in over {target.over}?</p>

          {!user ? (
            <div className="mt-3">
              <LoginGate message="Log in to predict the next over." />
            </div>
          ) : user.role === 'admin' ? (
            <p className="mt-3 rounded-xl border border-line bg-card px-3 py-2.5 text-xs text-muted">
              Predictions are for fan accounts only. You are signed in as an admin.
            </p>
          ) : submitted ? (
            <div className="mt-3 rounded-xl border border-accent/40 bg-accent/10 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-accent">Submitted</span>
                <span className="badge border-accent/35 bg-card2 text-accent tnum">
                  {submitted.bucket.replace('-', '–')} runs
                </span>
              </div>
              <p className="mt-1 text-xs text-muted">
                Locks automatically on the first delivery of over {submitted.over}.
              </p>
            </div>
          ) : (
            <div className="mt-3 space-y-2.5">
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Select runs bucket">
                {BUCKETS.map((bucket) => {
                  const isActive = selected === bucket;
                  return (
                    <button
                      key={bucket}
                      type="button"
                      role="radio"
                      aria-checked={isActive}
                      className={`bucket-card ${isActive ? 'bucket-card-active' : ''}`}
                      disabled={submitting || remaining > 0}
                      onClick={() => {
                        setSelected(bucket);
                        setError(null);
                      }}
                    >
                      <span className="text-base font-extrabold leading-tight">{bucket.replace('-', '–')}</span>
                      <span className={`mt-0.5 text-[10px] font-medium ${isActive ? 'text-accent' : 'text-muted'}`}>
                        {bucketSubtitle(bucket)}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                className="btn-primary w-full"
                disabled={!selected || submitting || remaining > 0}
                onClick={() => void submit()}
              >
                {submitting
                  ? 'Submitting…'
                  : selected
                    ? `Submit Prediction (${selected.replace('-', '–')})`
                    : 'Select a range to predict'}
              </button>

              <p className="text-center text-[11px] text-muted">
                Locks once over {target.over} begins · Free points only
              </p>

              {remaining > 0 && (
                <p className="text-center text-xs text-warn" role="status">
                  Rate limited. Try again in {remaining}s.
                </p>
              )}
              {error && (
                <p className="rounded-lg border border-wicket/30 bg-wicketbg/50 px-3 py-2 text-xs text-[#FFB4B6]" role="alert">
                  {error}
                </p>
              )}
              {message && (
                <p className="rounded-lg border border-accent/35 bg-accent/10 px-3 py-2 text-xs text-accent" role="status">
                  {message}
                </p>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-3 rounded-xl border border-line bg-card2 p-3.5 text-sm text-muted">
          {snapshot.innings === 2 && snapshot.score.overs === '20.0'
            ? 'Innings complete. Predictions open when the next innings starts.'
            : 'No over is currently open for predictions.'}
        </div>
      )}

      {user && current.some((p) => p.over !== target?.over) && (
        <div className="mt-4">
          <h3 className="section-label">Your picks this innings</h3>
          <div className="mt-1.5">
            {loading && current.length === 0 ? (
              <Skeleton className="h-16 w-full" />
            ) : (
              <PredictionHistoryList history={current.filter((p) => p.over !== target?.over).slice(0, 6)} />
            )}
          </div>
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ chat */
function ChatPanel({ compact = false }: { compact?: boolean }) {
  const { matchId, state, status, appendChat } = useMatch();
  const { user } = useAuth();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ kind: 'blocked' | 'unavailable' | 'rate' | 'auth' | 'other'; message: string; retryText?: string } | null>(null);
  const [retryUntil, setRetryUntil] = useState<number | null>(null);
  const [nearBottom, setNearBottom] = useState(true);
  const remaining = useRetryCountdown(retryUntil, () => {
    setRetryUntil(null);
    setError((prev) => (prev?.kind === 'rate' ? null : prev));
  });
  const listRef = useRef<HTMLDivElement>(null);
  const submittingRef = useRef(false);
  const forceScrollRef = useRef(false);

  const handleScroll = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    setNearBottom(distance < 72);
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (nearBottom || forceScrollRef.current) {
      el.scrollTop = el.scrollHeight;
      forceScrollRef.current = false;
    }
  }, [state.chat.length, nearBottom]);

  async function sendMessage(rawValue: string) {
    const trimmed = rawValue.trim();
    if (!trimmed || submittingRef.current || !user || user.role !== 'fan' || remaining > 0) return;
    if (trimmed.length > 200) {
      setError({ kind: 'blocked', message: 'Message must be 1 to 200 characters.' });
      return;
    }
    submittingRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.postChat(matchId, trimmed);
      forceScrollRef.current = true;
      appendChat({ id: res.id, name: res.name, text: res.text, at: res.at, user_id: res.user_id });
      setText('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) {
        const reconciled = await reconcileSentMessage(trimmed);
        if (!reconciled) {
          setError({ kind: 'other', message: 'Could not send your message. Check your connection.', retryText: trimmed });
        }
      } else if (err instanceof ApiError) {
        if (err.status === 429) {
          setError({ kind: 'rate', message: 'Rate limit reached (5 attempts per 10 seconds).' });
          setRetryUntil(Date.now() + (err.retryAfter ?? 10) * 1000);
        } else if (err.status === 503) {
          setError({
            kind: 'unavailable',
            message: err.message || 'Chat moderation is temporarily unavailable. Please try again soon.',
            retryText: trimmed,
          });
        } else if (err.status === 422) {
          setError({
            kind: 'blocked',
            message: err.message || 'Message blocked by moderation. Keep chat friendly.',
          });
        } else if (err.status === 401) {
          setError({ kind: 'auth', message: 'Session expired. Log in again to chat.' });
        } else {
          setError({ kind: 'other', message: err.message, retryText: trimmed });
        }
      } else {
        // Uncertain network failure: the message may have been stored before the reply was lost.
        // Reconcile against chat history before offering a resend, so the fan does not post twice.
        const reconciled = await reconcileSentMessage(trimmed);
        if (!reconciled) {
          setError({ kind: 'other', message: 'Could not send your message. Check your connection.', retryText: trimmed });
        }
      }
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  async function reconcileSentMessage(trimmed: string): Promise<boolean> {
    if (!user) return false;
    try {
      const history = await apiClient.chat(matchId);
      const found = history.messages.find((m) => m.user_id === user.id && m.text === trimmed);
      if (!found) return false;
      forceScrollRef.current = true;
      appendChat(found);
      setText('');
      setError(null);
      return true;
    } catch {
      return false;
    }
  }

  function submit(e?: FormEvent) {
    e?.preventDefault();
    void sendMessage(text);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(text);
    }
  }

  const noticeTone =
    error?.kind === 'unavailable' || error?.kind === 'rate'
      ? 'border-warn/35 bg-warnbg text-warn'
      : 'border-wicket/35 bg-wicketbg/60 text-[#FFB4B6]';

  return (
    <section className="card flex flex-col overflow-hidden" aria-label="Fan Chat">
      <div className="flex items-center justify-between gap-2 border-b border-line px-3.5 py-2.5 sm:px-4">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-bold text-fg">Fan Chat</h2>
          <span className="rounded-md border border-line bg-card2 px-1.5 py-0.5 text-[10px] font-medium text-muted">
            Moderated
          </span>
        </div>
        {state.online !== null ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-muted tnum" aria-live="polite">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
            {state.online} online
          </span>
        ) : (
          <span className="text-[11px] text-muted">
            {status === 'offline' ? 'Offline' : 'Presence unavailable'}
          </span>
        )}
      </div>

      {/* Scrollable message list */}
      <div
        ref={listRef}
        onScroll={handleScroll}
        className={`flex-1 space-y-2.5 overflow-y-auto bg-card2/70 p-3 ${
          compact ? 'h-60 max-h-64' : 'h-[min(46dvh,380px)] min-h-[190px]'
        }`}
        aria-label="Chat messages"
        role="log"
        aria-live="polite"
      >
        {state.chat.length === 0 ? (
          <div className="flex h-full min-h-[140px] flex-col items-center justify-center px-4 text-center">
            <p className="text-sm font-medium text-fg">No messages yet</p>
            <p className="mt-1 max-w-[240px] text-xs text-muted">
              Start the match conversation. Messages are checked by moderation before posting.
            </p>
          </div>
        ) : (
          state.chat.map((m: ChatMessage) => {
            const isOwn = Boolean(user && m.user_id && m.user_id === user.id);
            return (
              <div key={m.id} className={`flex items-end gap-2 ${isOwn ? 'justify-end' : 'justify-start'}`}>
                {!isOwn && (
                  <span
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-elevated text-[10px] font-bold text-fg"
                    aria-hidden="true"
                  >
                    {initials(m.name)}
                  </span>
                )}
                <div
                  className={`max-w-[82%] rounded-2xl border px-3 py-2 ${
                    isOwn
                      ? 'rounded-br-md border-accent/30 bg-accent/12 text-fg'
                      : 'rounded-bl-md border-line bg-elevated text-fg'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 text-[10px]">
                    <span className={`truncate font-semibold ${isOwn ? 'text-accent' : 'text-fg/85'}`}>
                      {isOwn ? 'You' : m.name}
                    </span>
                    <span className="shrink-0 text-muted tnum">{formatTime(m.at)}</span>
                  </div>
                  <p className="mt-0.5 whitespace-pre-wrap break-words text-[13px] leading-snug text-fg/95">
                    {m.text}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Sticky composer footer */}
      <div className="sticky bottom-0 border-t border-line bg-card p-3">
        {!user ? (
          <LoginGate message="Log in to join the live fan chat." />
        ) : user.role === 'admin' ? (
          <p className="rounded-xl border border-line bg-card2 px-3 py-2.5 text-center text-xs text-muted">
            Fan Chat posting requires a fan account. You are signed in as an admin.
          </p>
        ) : (
          <form onSubmit={submit} className="space-y-2">
            {error && (
              <div
                role="alert"
                className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs leading-relaxed ${noticeTone}`}
              >
                <div className="min-w-0">
                  <span className="font-semibold">
                    {error.kind === 'unavailable'
                      ? 'Moderation notice: '
                      : error.kind === 'blocked'
                        ? 'Not sent: '
                        : ''}
                  </span>
                  {error.message}
                  {error.kind === 'rate' && remaining > 0 && (
                    <span className="ml-1 font-semibold tnum">Retry in {remaining}s.</span>
                  )}
                </div>
                {error.retryText && !busy && remaining === 0 && (
                  <button
                    type="button"
                    className="!min-h-[30px] shrink-0 rounded-lg border border-current/35 px-2.5 text-[11px] font-semibold hover:bg-white/5"
                    onClick={() => void sendMessage(error.retryText!)}
                  >
                    Retry
                  </button>
                )}
              </div>
            )}

            <div className="flex items-end gap-2">
              <textarea
                rows={1}
                className="input max-h-24 flex-1 resize-none py-2.5 text-sm leading-snug"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={handleKeyDown}
                maxLength={200}
                placeholder="Type a message… (Enter to send)"
                aria-label="Chat message"
                autoComplete="off"
                disabled={busy || remaining > 0}
              />
              <button
                type="submit"
                className="btn-primary !min-w-[44px] shrink-0 !px-3"
                disabled={busy || remaining > 0 || text.trim().length === 0 || text.length > 200}
                aria-label={busy ? 'Checking message' : 'Send message'}
              >
                {busy ? (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#05160E]/30 border-t-[#05160E]" aria-hidden="true" />
                ) : (
                  <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                    <path d="M4 12l16-8-6 16-3-6-7-2z" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
              <span>
                {busy
                  ? 'Checking message with moderation…'
                  : remaining > 0
                    ? `Cooldown active · ${remaining}s remaining`
                    : 'Shift+Enter for new line · 5 msgs / 10s'}
              </span>
              <span
                className={`shrink-0 tnum ${
                  text.length >= 200 ? 'font-semibold text-wicket' : text.length >= 175 ? 'text-warn' : ''
                }`}
                aria-live="polite"
              >
                {text.length}/200
              </span>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------- ask */
const SUGGESTED_QUESTIONS = [
  'Who is the top scorer?',
  'What is the current run rate?',
  'How many sixes have been hit?',
  'What happened in the last over?',
  'Who has taken the most wickets?',
  'What is the required run rate?',
];

interface AskTurn {
  id: string;
  question: string;
  answer?: string;
  supported?: boolean;
  intent?: string;
  source?: 'verified_sql' | 'intent_llm' | 'unsupported';
  error?: string;
  pending?: boolean;
  player?: string | null;
  staleNote?: string;
  cycle?: number;
  innings?: number;
}

function AskSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { matchId, state } = useMatch();
  const { user } = useAuth();
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const [busy, setBusy] = useState(false);
  const [retryUntil, setRetryUntil] = useState<number | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceHint, setVoiceHint] = useState<string | null>(null);
  const [lastPlayer, setLastPlayer] = useState<string | null>(null);
  const remaining = useRetryCountdown(retryUntil, () => setRetryUntil(null));
  const recognitionRef = useRef<any>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const submittingRef = useRef(false);
  const lastPlayerRef = useRef<string | null>(null);
  const snapshotRef = useRef(state.snapshot);
  snapshotRef.current = state.snapshot;

  function stopRecognition() {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      try {
        rec.onend = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.stop?.();
        rec.abort?.();
      } catch {
        // ignore
      }
    }
    setListening(false);
  }

  function handleClose() {
    stopRecognition();
    onClose();
  }

  const speechSupported = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const w = window as any;
    return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
  }, []);

  useEffect(() => {
    return () => {
      stopRecognition();
    };
  }, []);

  useEffect(() => {
    if (!open) {
      stopRecognition();
      setVoiceError(null);
    }
  }, [open]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns.length, busy, open]);

  async function ask(rawQ: string, retryTurnId?: string) {
    const trimmed = rawQ.trim();
    if (!trimmed || submittingRef.current || !user || user.role !== 'fan' || remaining > 0) return;
    if (trimmed.length > 300) return;
    submittingRef.current = true;
    setBusy(true);
    setVoiceError(null);
    setVoiceHint(null);
    const id = retryTurnId || `ask-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const startedSnap = snapshotRef.current;
    const startedCycle = startedSnap?.cycle;
    const startedInnings = startedSnap?.innings;

    if (retryTurnId) {
      setTurns((prev) => prev.map((t) => (t.id === id ? { ...t, pending: true, error: undefined, staleNote: undefined } : t)));
    } else {
      setTurns((prev) => [...prev, { id, question: trimmed, pending: true, cycle: startedCycle, innings: startedInnings }]);
      setQuestion('');
    }

    try {
      const res = await apiClient.askDetailed(matchId, trimmed, lastPlayerRef.current);
      const current = snapshotRef.current;
      const movedOn =
        current !== null &&
        startedCycle !== undefined &&
        startedInnings !== undefined &&
        (current.cycle !== startedCycle || current.innings !== startedInnings);
      const staleNote = movedOn
        ? `The match moved to cycle ${current!.cycle} (innings ${current!.innings}) while this answer was being prepared. This answer reflects cycle ${startedCycle} (innings ${startedInnings}).`
        : undefined;
      if (!staleNote && res.player) {
        lastPlayerRef.current = res.player;
        setLastPlayer(res.player);
      }
      setTurns((prev) =>
        prev.map((t) =>
          t.id === id
            ? {
                ...t,
                pending: false,
                answer: res.answer,
                supported: res.supported,
                intent: res.intent,
                source: res.source,
                player: res.player,
                staleNote,
                error: undefined,
              }
            : t,
        ),
      );
    } catch (err) {
      let message = 'Could not get an answer. Try again.';
      if (err instanceof ApiError) {
        if (err.status === 429) {
          const secs = err.retryAfter ?? 60;
          message = `Question limit reached (10/min). Try again in ${secs}s.`;
          setRetryUntil(Date.now() + secs * 1000);
        } else if (err.status === 401) {
          message = 'Session expired. Log in again to ask.';
        } else {
          message = err.message;
        }
      }
      setTurns((prev) => prev.map((t) => (t.id === id ? { ...t, pending: false, error: message } : t)));
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void ask(question);
    }
  }

  function toggleVoice() {
    if (!speechSupported) return;
    if (listening) {
      stopRecognition();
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
        // Voice only fills the box. The fan reviews and edits the text before sending.
        setQuestion(transcript.slice(0, 300));
        setVoiceHint('Voice transcript added. Review or edit it, then press Ask.');
        setVoiceError(null);
      }
      setListening(false);
    };
    rec.onend = () => {
      if (recognitionRef.current === rec) recognitionRef.current = null;
      setListening(false);
    };
    rec.onerror = (event: any) => {
      setListening(false);
      const code = String(event?.error || '');
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        setVoiceError('Microphone permission was denied. Allow microphone access in your browser, or type your question.');
      } else if (code === 'no-speech') {
        setVoiceError('No speech detected. Tap the mic and try again, or type your question.');
      } else if (code === 'audio-capture') {
        setVoiceError('No microphone was found. Type your question instead.');
      } else if (code === 'network') {
        setVoiceError('Voice recognition needs a network connection. Type your question instead.');
      } else if (code !== 'aborted') {
        setVoiceError('Voice input stopped. Type your question instead.');
      }
    };
    recognitionRef.current = rec;
    setListening(true);
    setVoiceError(null);
    setVoiceHint(null);
    try {
      rec.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setVoiceError('Voice input could not start. Type your question instead.');
    }
  }

  const followUps = lastPlayer
    ? ['How many sixes has he hit?', 'How many fours has he hit?', 'What are his stats?']
    : SUGGESTED_QUESTIONS.slice(0, 4);

  return (
    <Sheet
      open={open}
      onClose={handleClose}
      title="Ask the Match"
      subtitle="Answers computed from live database stats · AI only interprets phrasing"
      flush
    >
      {!user ? (
        <div className="p-4">
          <LoginGate message="Log in to ask questions about the live match." />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Conversation thread */}
          <div ref={listRef} className="min-h-[200px] flex-1 space-y-3 overflow-y-auto p-4">
            {turns.length === 0 ? (
              <div className="space-y-3">
                <div className="rounded-2xl border border-ai/30 bg-aibg/50 p-3.5 text-sm leading-relaxed text-fg/90">
                  <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-aitext">
                    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true">
                      <path d="M12 2l1.8 5.7L19.5 9l-5.7 1.8L12 16.5l-1.8-5.7L4.5 9l5.7-1.3L12 2z" />
                    </svg>
                    Match Assistant
                  </div>
                  Ask about the score, run rate, required rate, top scorer, top wicket taker, sixes, fours, last over, or any player’s live stats.
                </div>
                <div>
                  <p className="section-label mb-2">Suggested questions</p>
                  <div className="flex flex-wrap gap-2">
                    {SUGGESTED_QUESTIONS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        className="!min-h-[38px] rounded-full border border-line bg-card2 px-3 py-1.5 text-xs font-medium text-fg transition-colors hover:border-ai/45 hover:bg-aibg/40 disabled:opacity-50"
                        onClick={() => void ask(q)}
                        disabled={busy || remaining > 0 || user.role === 'admin'}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <>
                {turns.map((turn) => (
                  <div key={turn.id} className="space-y-2 animate-fade-up">
                    {/* User bubble */}
                    <div className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-br-md border border-accent/30 bg-accent/12 px-3.5 py-2 text-sm text-fg">
                        {turn.question}
                      </div>
                    </div>

                    {/* Assistant bubble */}
                    <div className="flex items-start gap-2">
                      <span
                        className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-ai/35 bg-aibg text-aitext"
                        aria-hidden="true"
                      >
                        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor">
                          <path d="M12 2l1.8 5.7L19.5 9l-5.7 1.8L12 16.5l-1.8-5.7L4.5 9l5.7-1.3L12 2z" />
                        </svg>
                      </span>
                      <div className="min-w-0 max-w-[88%] rounded-2xl rounded-bl-md border border-ai/30 bg-aibg/55 px-3.5 py-2.5 text-sm">
                        {turn.pending ? (
                          <div className="flex items-center gap-1.5 py-1" role="status" aria-label="Checking match data">
                            <span className="h-1.5 w-1.5 animate-dot-bounce rounded-full bg-aitext" />
                            <span className="h-1.5 w-1.5 animate-dot-bounce rounded-full bg-aitext [animation-delay:140ms]" />
                            <span className="h-1.5 w-1.5 animate-dot-bounce rounded-full bg-aitext [animation-delay:280ms]" />
                            <span className="ml-1 text-xs text-muted">Checking live stats…</span>
                          </div>
                        ) : turn.error ? (
                          <div className="space-y-2" role="alert">
                            <p className="text-xs text-[#FFB4B6]">{turn.error}</p>
                            {remaining === 0 && (
                              <button
                                type="button"
                                className="!min-h-[32px] rounded-lg border border-wicket/35 bg-wicketbg/50 px-2.5 text-xs font-semibold text-fg hover:bg-wicketbg"
                                onClick={() => void ask(turn.question, turn.id)}
                                disabled={busy}
                              >
                                Retry question
                              </button>
                            )}
                          </div>
                        ) : (
                          <>
                            <div className="mb-1 flex flex-wrap items-center gap-1.5">
                              {turn.source === 'verified_sql' && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 text-[10px] font-semibold text-accent">
                                  Verified match data
                                </span>
                              )}
                              {turn.source === 'intent_llm' && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-ai/35 bg-ai/15 px-2 py-0.5 text-[10px] font-semibold text-aitext">
                                  AI-interpreted · SQL stats
                                </span>
                              )}
                              {turn.supported === false && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-line2 bg-card px-2 py-0.5 text-[10px] font-semibold text-muted">
                                  Unsupported question
                                </span>
                              )}
                            </div>
                            <p className="leading-relaxed text-fg/95" aria-live="polite">
                              {turn.answer}
                            </p>
                            {turn.cycle !== undefined && (
                              <p className="mt-1.5 text-[10px] text-muted tnum">
                                Answered for cycle {turn.cycle} · innings {turn.innings}
                              </p>
                            )}
                            {turn.staleNote && (
                              <p className="mt-2 rounded-lg border border-warn/35 bg-warnbg px-2.5 py-1.5 text-[11px] leading-snug text-warn" role="status">
                                {turn.staleNote}
                              </p>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                ))}

                {/* Compact quick follow-ups */}
                {!busy && (
                  <div className="pt-1">
                    <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                      {followUps.map((q) => (
                        <button
                          key={q}
                          type="button"
                          className="!min-h-[34px] shrink-0 whitespace-nowrap rounded-full border border-line bg-card2 px-2.5 text-[11px] text-muted transition-colors hover:border-ai/40 hover:text-fg"
                          onClick={() => void ask(q)}
                          disabled={remaining > 0}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Sticky composer */}
          <div className="shrink-0 border-t border-line bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {user.role === 'admin' ? (
              <p className="rounded-xl border border-line bg-card2 px-3 py-2.5 text-center text-xs text-muted">
                Ask the Match requires a fan account. You are signed in as an admin.
              </p>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void ask(question);
                }}
                className="space-y-1.5"
              >
                {voiceError && (
                  <p className="text-xs text-[#FFB4B6]" role="alert">
                    {voiceError}
                  </p>
                )}
                {listening && (
                  <p className="text-xs text-aitext" role="status">
                    Listening… speak your question. The text goes into the box so you can review it first.
                  </p>
                )}
                {voiceHint && !listening && (
                  <p className="text-xs text-accent" role="status">
                    {voiceHint}
                  </p>
                )}
                <div className="flex items-end gap-2">
                  <textarea
                    rows={1}
                    className="input max-h-24 flex-1 resize-none py-2.5 text-sm leading-snug"
                    value={question}
                    onChange={(e) => {
                      setQuestion(e.target.value);
                      if (voiceHint) setVoiceHint(null);
                    }}
                    onKeyDown={handleKeyDown}
                    maxLength={300}
                    placeholder="Ask about score, players, overs…"
                    aria-label="Your question"
                    disabled={busy || remaining > 0}
                  />
                  {speechSupported && (
                    <button
                      type="button"
                      className={`btn-ghost !min-w-[44px] shrink-0 !px-2.5 ${listening ? 'border-ai text-aitext' : ''}`}
                      onClick={toggleVoice}
                      aria-label={listening ? 'Stop voice input' : 'Ask by voice'}
                      aria-pressed={listening}
                    >
                      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <rect x="9" y="3" width="6" height="11" rx="3" />
                        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" strokeLinecap="round" />
                      </svg>
                    </button>
                  )}
                  <button
                    type="submit"
                    className="btn-primary !min-w-[44px] shrink-0 !px-3.5"
                    disabled={busy || remaining > 0 || question.trim().length === 0}
                    aria-label="Send question"
                  >
                    {busy ? (
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#05160E]/30 border-t-[#05160E]" aria-hidden="true" />
                    ) : (
                      'Ask'
                    )}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
                  <span>
                    {remaining > 0
                      ? `Limit reached · retry in ${remaining}s`
                      : listening
                        ? 'Listening… tap the mic to stop'
                        : 'Enter to send · Shift+Enter for new line'}
                  </span>
                  {turns.length > 0 && (
                    <button
                      type="button"
                      className="!min-h-[28px] text-[11px] font-medium text-muted hover:text-fg"
                      onClick={() => {
                        stopRecognition();
                        setTurns([]);
                        setLastPlayer(null);
                        lastPlayerRef.current = null;
                        setVoiceHint(null);
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>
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

  const tabListRef = useRef<HTMLDivElement>(null);

  function selectTab(key: TabKey) {
    const next = new URLSearchParams(params);
    if (key === 'live') next.delete('tab');
    else next.set('tab', key);
    setParams(next, { replace: true });
  }

  function onTabKeyDown(e: React.KeyboardEvent, idx: number) {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    const targetTab = tabs[nextIdx];
    selectTab(targetTab.key);
    const btn = tabListRef.current?.querySelector<HTMLButtonElement>(`#tab-${targetTab.key}`);
    btn?.focus();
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
            <p className="text-[11px] text-muted">Simulated T20 · always on</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <MachineBadge status={status} />
          <AdminSimulateButton />
        </div>
      </div>

      {status !== 'live' && (
        <div
          className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-warn/35 bg-warnbg px-3.5 py-2.5 text-xs text-warn"
          role="status"
          aria-live="polite"
        >
          <span>
            {status === 'offline' || stale
              ? 'You are offline. Showing the last saved score.'
              : status === 'reconnecting'
                ? 'Connection lost. Reconnecting and catching up…'
                : status === 'catching_up'
                  ? 'Catching up on missed balls…'
                  : 'Connecting to the live match…'}
          </span>
          {(status === 'offline' || status === 'reconnecting') && (
            <button
              type="button"
              className="!min-h-[32px] shrink-0 rounded-lg border border-warn/40 px-2.5 font-semibold text-warn hover:bg-warn/10"
              onClick={retry}
            >
              Retry
            </button>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0">
          <div className="sticky top-14 z-20 bg-bg/95 pt-1 pb-2 backdrop-blur-sm lg:top-16">
            <ScoreStrip snapshot={snapshot} status={status} />
          </div>

          <div className="mt-1 overflow-hidden rounded-xl border border-line bg-card">
            <div
              ref={tabListRef}
              className="flex w-full"
              role="tablist"
              aria-label="Match sections"
            >
              {tabs.map((tab, idx) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  id={`tab-${tab.key}`}
                  tabIndex={activeTab === tab.key ? 0 : -1}
                  aria-selected={activeTab === tab.key}
                  aria-controls={`panel-${tab.key}`}
                  className={`tab-btn ${
                    activeTab === tab.key ? 'text-accent' : 'text-muted hover:text-fg'
                  }`}
                  onClick={() => selectTab(tab.key)}
                  onKeyDown={(e) => onTabKeyDown(e, idx)}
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
