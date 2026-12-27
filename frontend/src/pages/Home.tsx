import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../api';
import {
  BallChip,
  BottomNav,
  ConnectionLabel,
  EmptyState,
  ErrorState,
  PageShell,
  Sheet,
  Skeleton,
  TeamShield,
  TopBar,
} from '../components';
import { useHighlightsRail, useHomeLive } from '../homeLive';
import type { Ball, HighlightItem, MatchSummary } from '../types';
import { chipFor, highlightPhotoFor } from '../utils';

function heroImageForMatch(matchId: string): string {
  if (matchId === 'demo') return '/art/hero-batter.jpg';
  if (matchId === 'pune-delhi') return '/art/highlight-drive.jpg';
  if (matchId === 'chennai-kolkata') return '/art/highlight-bowler.jpg';
  if (matchId === 'bengaluru-hyderabad') return '/art/highlight-six.jpg';
  return '/art/hero-batter.jpg';
}

function lastCompletedOverBalls(balls: Ball[], currentCycle: number, currentInnings: number): Ball[] {
  const innBalls = balls.filter((b) => b.cycle === currentCycle && b.innings === currentInnings);
  if (innBalls.length === 0) return [];
  const latest = innBalls[innBalls.length - 1];
  const latestOver = latest.over;
  const inLatest = innBalls.filter((b) => b.over === latestOver);
  const legalInLatest = inLatest.filter((b) => b.is_legal).length;
  if (legalInLatest === 6 || latestOver === 1) return inLatest.slice(-6);
  const prev = innBalls.filter((b) => b.over === latestOver - 1);
  return prev.length > 0 ? prev.slice(-6) : inLatest.slice(-6);
}

function shortHeadline(item: HighlightItem): string {
  return item.headline || item.result;
}

function recapScoreSummary(item: HighlightItem): string {
  if (!item.innings || item.innings.length === 0) return '';
  return item.innings.map((inn) => `${inn.runs}/${inn.wickets}`).join(' vs ');
}

export default function HomePage() {
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [matchesLoaded, setMatchesLoaded] = useState(false);
  const [matchesError, setMatchesError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState('demo');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const touchStartX = useRef<number | null>(null);

  const loadMatches = useCallback(async () => {
    try {
      const res = await apiClient.matches();
      setMatches(res.matches);
      setMatchesError(null);
      setMatchesLoaded(true);
      try {
        localStorage.setItem('krikbuzz:home_matches', JSON.stringify({ matches: res.matches, at: Date.now() }));
      } catch {
        // ignore storage errors
      }
    } catch (err: any) {
      try {
        const raw = localStorage.getItem('krikbuzz:home_matches');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed?.matches) && parsed.matches.length > 0) {
            setMatches(parsed.matches);
            setMatchesLoaded(true);
            return;
          }
        }
      } catch {
        // ignore
      }
      setMatchesError(err?.message || 'Could not load matches.');
      setMatchesLoaded(true);
    }
  }, []);

  useEffect(() => {
    void loadMatches();
    // Keep non-selected fixture cards current while visible without polling the hero WS stream.
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) {
        void loadMatches();
      }
    }, 8000);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) {
        void loadMatches();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadMatches]);

  // Live WebSocket feed for the currently selected fixture (zero polling when healthy).
  const live = useHomeLive(selectedId);
  const activeSnap = live.snapshot?.id === selectedId ? live.snapshot : null;
  const activeMatchSummary = matches.find((m) => m.id === selectedId) ?? matches[0];
  const score = activeSnap?.score ?? activeMatchSummary?.score;
  const title = activeSnap?.title ?? activeMatchSummary?.title ?? 'Mumbai Blues vs Coastal Gold';
  const [teamA, teamB] = title.includes(' vs ')
    ? title.split(' vs ')
    : [activeMatchSummary?.team_a ?? '', activeMatchSummary?.team_b ?? ''];
  const currentCycle = activeSnap?.cycle ?? activeMatchSummary?.cycle ?? 1;
  const currentInnings = activeSnap?.innings ?? activeMatchSummary?.innings ?? 1;

  const railRefreshKey = activeSnap ? (activeSnap.last_result_cycle ?? activeSnap.cycle) : undefined;
  const rail = useHighlightsRail(selectedId, railRefreshKey, live.status);

  const lastOverBalls = useMemo(() => {
    if (live.balls.length > 0) {
      const computed = lastCompletedOverBalls(live.balls, currentCycle, currentInnings);
      if (computed.length > 0) return computed;
    }
    return (activeSnap?.this_over ?? activeMatchSummary?.this_over ?? []).slice(-6);
  }, [live.balls, activeSnap?.this_over, activeMatchSummary?.this_over, currentCycle, currentInnings]);

  // Key live moments (boundaries and wickets) restored from previous UI version.
  const keyMoments = useMemo(() => {
    return live.balls
      .filter(
        (b) =>
          b.cycle === currentCycle &&
          b.innings === currentInnings &&
          (b.wicket || b.runs_bat === 4 || b.runs_bat === 6),
      )
      .slice(-6)
      .reverse();
  }, [live.balls, currentCycle, currentInnings]);

  const selectedIdx = Math.max(0, matches.findIndex((m) => m.id === selectedId));

  function cycleMatch(delta: number) {
    if (matches.length <= 1) return;
    const nextIdx = (selectedIdx + delta + matches.length) % matches.length;
    setSelectedId(matches[nextIdx].id);
  }

  async function handleLoadMore() {
    if (loadingMore || rail.nextCursor === null) return;
    setLoadingMore(true);
    try {
      await rail.loadMore();
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div className="min-h-[100dvh] bg-bg">
      <TopBar />

      <main className="mx-auto w-full max-w-[1200px] px-4 pb-24 pt-2 sm:px-5 lg:pb-12 lg:pt-5">
        {matchesError && !score && !live.snapshot ? (
          <div className="mt-4">
            <ErrorState
              message={matchesError}
              onRetry={() => {
                void loadMatches();
                live.retry();
              }}
            />
          </div>
        ) : !matchesLoaded && !score ? (
          <div className="space-y-5 pt-1" role="status" aria-label="Loading live match">
            <Skeleton className="aspect-[1/0.96] w-full rounded-[20px] lg:aspect-[16/7]" />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Skeleton className="h-24 w-full rounded-2xl" />
              <Skeleton className="h-24 w-full rounded-2xl" />
            </div>
            <Skeleton className="h-10 w-full rounded-full" />
          </div>
        ) : (
          <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-7">
            {/* Left column: Featured hero + Last over + Highlights sections (Live fixtures & Key moments) */}
            <div className="min-w-0">
              {/* Featured swipeable hero card */}
              <section
                aria-label="Featured live match"
                className="relative overflow-hidden rounded-[20px] bg-[#16221D] shadow-hero aspect-[1/0.94] sm:aspect-[16/10] lg:aspect-[16/8.6]"
                onTouchStart={(e) => {
                  touchStartX.current = e.touches[0]?.clientX ?? null;
                }}
                onTouchEnd={(e) => {
                  if (touchStartX.current === null) return;
                  const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
                  touchStartX.current = null;
                  if (Math.abs(dx) > 48) cycleMatch(dx < 0 ? 1 : -1);
                }}
              >
                <img
                  src={heroImageForMatch(selectedId)}
                  alt={`${teamA} vs ${teamB} match action`}
                  className="absolute inset-0 h-full w-full object-cover object-[72%_20%]"
                />
                <div
                  className="absolute inset-0"
                  style={{
                    background:
                      'linear-gradient(90deg, rgba(16,28,23,0.90) 0%, rgba(16,28,23,0.64) 45%, rgba(16,28,23,0.14) 76%, rgba(16,28,23,0.04) 100%)',
                  }}
                  aria-hidden="true"
                />
                <div
                  className="absolute inset-0"
                  style={{
                    background:
                      'linear-gradient(0deg, rgba(12,22,18,0.84) 0%, rgba(12,22,18,0.22) 45%, rgba(12,22,18,0.08) 100%)',
                  }}
                  aria-hidden="true"
                />

                {matches.length > 1 && (
                  <button
                    type="button"
                    className="absolute right-3.5 top-3.5 inline-flex !min-h-[36px] items-center gap-1.5 rounded-full bg-black/45 px-3 text-[11px] font-semibold text-white backdrop-blur-sm transition-colors hover:bg-black/65 lg:hidden"
                    onClick={() => setPickerOpen(true)}
                  >
                    All matches ({matches.length})
                  </button>
                )}

                <div className="absolute inset-x-0 bottom-0 flex flex-col items-start p-5 sm:p-6 lg:p-8">
                  <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.09em] text-white/95">
                    <span
                      className={`h-2 w-2 rounded-full ${live.status === 'live' ? 'bg-live' : 'bg-[#E6C44D]'}`}
                      aria-hidden="true"
                    />
                    <span>
                      {live.status === 'live' ? 'LIVE' : live.status === 'offline' ? 'OFFLINE' : 'SYNCING'}
                    </span>
                    <span className="text-white/60">/</span>
                    <span className="text-white/90">Simulated T20</span>
                  </div>

                  <h1 className="mt-2 max-w-[70%] text-[24px] font-bold leading-[1.08] tracking-[-0.02em] text-white sm:text-[30px] lg:text-[36px]">
                    {teamA}
                    {teamB && (
                      <span className="mt-0.5 block text-[17px] font-normal text-white/90 sm:text-[20px]">
                        vs {teamB}
                      </span>
                    )}
                  </h1>

                  {score && (
                    <div className="mt-2" aria-live="polite">
                      <p className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                        <span className="score-display text-[44px] text-white sm:text-[52px] lg:text-[58px]">
                          {score.runs}/{score.wickets}
                        </span>
                        <span className="text-[15px] font-normal text-white/90 tnum sm:text-base">
                          ({score.overs} ov)
                        </span>
                      </p>
                      <p className="mt-0.5 text-[12px] font-medium text-white/85 tnum">
                        {(activeSnap?.batting_team_name ?? activeMatchSummary?.batting_team_name ?? teamA)} batting ·{' '}
                        {activeSnap?.innings === 2 && activeSnap.runs_needed !== null && activeSnap.balls_remaining !== null
                          ? `Need ${activeSnap.runs_needed} in ${activeSnap.balls_remaining} balls${
                              activeSnap.required_rate !== null ? ` · RRR ${activeSnap.required_rate.toFixed(2)}` : ''
                            }`
                          : `CRR ${score.run_rate.toFixed(2)}`}
                      </p>
                    </div>
                  )}

                  {live.status !== 'live' && live.stale && (
                    <p className="mt-1 text-[11px] font-medium text-[#F5D67B]">
                      {live.lastUpdatedAt
                        ? `Last updated ${new Date(live.lastUpdatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase()}`
                        : 'Showing saved score'}
                    </p>
                  )}

                  <div className="mt-4 flex w-full items-center justify-between gap-3">
                    <Link
                      to={`/match/${selectedId}`}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-bg px-5 text-[14px] font-semibold text-accent shadow-soft transition-colors hover:bg-white"
                    >
                      Open match
                      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
                        <path d="M7 17L17 7M9 7h8v8" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </Link>

                    {matches.length > 1 && (
                      <div className="flex items-center gap-1.5" role="group" aria-label="Switch live fixture">
                        {matches.map((m, idx) => (
                          <button
                            key={m.id}
                            type="button"
                            aria-label={`View ${m.title}`}
                            aria-current={idx === selectedIdx ? 'true' : undefined}
                            onClick={() => setSelectedId(m.id)}
                            className="!min-h-[28px] !min-w-[20px] flex items-center justify-center p-1"
                          >
                            <span
                              className={`block h-1.5 rounded-full transition-all ${
                                idx === selectedIdx ? 'w-5 bg-white' : 'w-1.5 bg-white/50 hover:bg-white/80'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </section>

              {/* Last over strip */}
              <section
                className="mt-4 flex items-center justify-between gap-3 border-b border-line pb-4"
                aria-label="Last over deliveries"
              >
                <h2 className="shrink-0 text-[15px] font-bold text-fg">Last over</h2>
                {lastOverBalls.length === 0 ? (
                  <span className="text-xs text-muted">Waiting for first delivery</span>
                ) : (
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                    {lastOverBalls.map((ball) => (
                      <BallChip key={ball.seq} ball={ball} />
                    ))}
                  </div>
                )}
              </section>

              {/* Highlights area with clear sections: 1. Live fixtures, 2. Key moments so far */}
              <section className="mt-6 space-y-6" aria-label="Match highlights and live fixtures">
                {/* Section 1: All live fixtures */}
                <div>
                  <div className="mb-3 flex items-baseline justify-between gap-2">
                    <div>
                      <h2 className="text-[19px] font-bold tracking-[-0.015em] text-fg">All live fixtures</h2>
                      <p className="text-[12px] text-muted">Select a fixture to preview above or jump straight in.</p>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-accent tnum">
                      <span className="h-1.5 w-1.5 rounded-full bg-live" aria-hidden="true" />
                      {matches.length} live
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {matches.map((m) => {
                      const isActive = m.id === selectedId;
                      const displayScore = isActive && activeSnap ? activeSnap.score : m.score;
                      const battingName =
                        (isActive && activeSnap ? activeSnap.batting_team_name : m.batting_team_name) || m.team_a;
                      const inn = isActive && activeSnap ? activeSnap.innings : m.innings;
                      const rrr = isActive && activeSnap ? activeSnap.required_rate : m.required_rate;
                      return (
                        <article
                          key={m.id}
                          className={`flex flex-col justify-between rounded-2xl border p-4 transition-colors ${
                            isActive
                              ? 'border-sage2 bg-sage/65 shadow-card'
                              : 'border-line bg-card hover:border-line2 hover:bg-card2/60'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedId(m.id)}
                            className="flex w-full items-start justify-between gap-3 text-left"
                            aria-pressed={isActive}
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <TeamShield name={m.team_a} size="md" />
                              <div className="min-w-0">
                                <p className="truncate text-[14px] font-bold text-fg">{m.team_a}</p>
                                <p className="truncate text-[12px] text-muted">vs {m.team_b}</p>
                              </div>
                            </div>
                            <div className="shrink-0 text-right tnum">
                              <p className={`text-[18px] font-bold leading-tight ${isActive ? 'text-accent' : 'text-fg'}`}>
                                {displayScore.runs}/{displayScore.wickets}
                              </p>
                              <p className="text-[11px] text-muted">{displayScore.overs} ov</p>
                            </div>
                          </button>

                          <div className="mt-3 flex items-center justify-between gap-2 border-t border-line/70 pt-2.5">
                            <span className="min-w-0 truncate text-[11px] text-muted tnum">
                              {battingName} batting · Inn {inn}
                              {rrr ? ` · RRR ${rrr.toFixed(2)}` : ` · CRR ${displayScore.run_rate.toFixed(2)}`}
                            </span>
                            <Link
                              to={`/match/${m.id}`}
                              className="inline-flex min-h-[28px] shrink-0 items-center gap-1 text-[12px] font-semibold text-accent hover:underline"
                            >
                              {isActive ? 'Watch' : 'Open'}
                              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
                                <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                            </Link>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>

                {/* Section 2: Key live moments from the selected match */}
                {keyMoments.length > 0 && (
                  <div>
                    <div className="mb-2.5 flex items-baseline justify-between gap-2">
                      <h2 className="text-[17px] font-bold tracking-[-0.01em] text-fg">Key moments so far</h2>
                      <Link
                        to={`/match/${selectedId}?tab=commentary`}
                        className="text-[12px] font-semibold text-accent hover:underline"
                      >
                        Full commentary →
                      </Link>
                    </div>
                    <div className="flex gap-3 overflow-x-auto pb-1 snap-x no-scrollbar">
                      {keyMoments.map((ball) => {
                        const chip = chipFor(ball);
                        return (
                          <Link
                            key={ball.seq}
                            to={`/match/${selectedId}?tab=commentary`}
                            className="flex w-[228px] shrink-0 snap-start flex-col rounded-2xl border border-line bg-card p-3.5 transition-colors hover:border-line2 hover:bg-card2/70"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-muted tnum">
                                Ov {ball.label} · {chip.label}
                              </span>
                              <BallChip ball={ball} />
                            </div>
                            <p className="mt-2 line-clamp-2 text-[13px] font-medium leading-snug text-fg">
                              {ball.commentary || `${ball.batter} off ${ball.bowler}`}
                            </p>
                            <p className="mt-1.5 truncate text-[11px] text-muted">
                              {ball.batter} · b. {ball.bowler}
                            </p>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              <p className="mt-6 hidden text-[11px] text-muted lg:block">
                Simulated T20 · Fictional teams · Free points only, no wagering.
              </p>
            </div>

            {/* Right sidebar (desktop): Recent highlights with distinct images per card */}
            <aside className="mt-7 lg:mt-0" aria-labelledby="recent-highlights-heading">
              <div className="flex items-baseline justify-between gap-2 pb-2.5">
                <div className="min-w-0">
                  <h2 id="recent-highlights-heading" className="text-[18px] font-bold tracking-[-0.015em] text-fg">
                    Recent highlights
                  </h2>
                  <p className="truncate text-[11px] text-muted">{title}</p>
                </div>
                {rail.items.length > 0 && (
                  <Link
                    to={`/match/${selectedId}/highlights/${rail.items[0].cycle}`}
                    className="inline-flex min-h-[32px] shrink-0 items-center gap-1 text-[12px] font-semibold text-accent hover:underline"
                  >
                    See all
                    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                      <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </Link>
                )}
              </div>

              {rail.loading && rail.items.length === 0 ? (
                <div className="space-y-3 rounded-2xl border border-line bg-card p-3">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="flex items-center gap-3">
                      <Skeleton className="h-[58px] w-[92px] shrink-0 rounded-xl" />
                      <div className="flex-1 space-y-2">
                        <Skeleton className="h-3.5 w-4/5" />
                        <Skeleton className="h-3 w-1/2" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : rail.error && rail.items.length === 0 ? (
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-card p-4 text-sm text-muted">
                  <span>{rail.error}</span>
                  <button
                    type="button"
                    onClick={rail.retry}
                    className="shrink-0 text-xs font-semibold text-accent underline"
                  >
                    Retry
                  </button>
                </div>
              ) : rail.items.length === 0 ? (
                <p className="rounded-2xl border border-line bg-card p-4 text-sm text-muted">
                  Completed match recaps appear here after the first full T20 result.
                </p>
              ) : (
                <div className="overflow-hidden rounded-2xl border border-line bg-card shadow-card">
                  <ul className="divide-y divide-line">
                    {rail.items.map((item) => (
                      <li key={`${selectedId}-${item.cycle}`}>
                        <Link
                          to={`/match/${selectedId}/highlights/${item.cycle}`}
                          className="group flex items-center gap-3 p-3 transition-colors hover:bg-card2/70"
                        >
                          <div className="h-[58px] w-[92px] shrink-0 overflow-hidden rounded-xl bg-elevated">
                            <img
                              src={highlightPhotoFor(item.cycle)}
                              alt={`Match ${item.cycle} recap`}
                              className="h-full w-full object-cover object-center transition-transform duration-200 group-hover:scale-[1.04]"
                              loading="lazy"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="line-clamp-2 text-[13px] font-bold leading-snug text-fg group-hover:text-accent">
                              {shortHeadline(item)}
                            </p>
                            <p className="mt-0.5 text-[11px] text-muted tnum">
                              Match {item.cycle}
                              {recapScoreSummary(item) ? ` · ${recapScoreSummary(item)}` : ''}
                            </p>
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>

                  {rail.nextCursor !== null && (
                    <div className="border-t border-line p-2.5">
                      <button
                        type="button"
                        onClick={() => void handleLoadMore()}
                        disabled={loadingMore}
                        className="btn-ghost w-full !min-h-[38px] rounded-xl text-xs"
                      >
                        {loadingMore ? 'Loading more…' : 'Load more recaps'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              <p className="mt-5 text-center text-[11px] text-muted lg:hidden">
                Simulated T20 · Fictional teams · Free points only, no wagering.
              </p>
            </aside>
          </div>
        )}
      </main>

      {/* Mobile fixture picker sheet */}
      <Sheet
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="All live matches"
        subtitle={`${matches.length} simultaneous simulated T20 fixtures`}
      >
        <div className="divide-y divide-line">
          {matches.map((m) => {
            const isSelected = m.id === selectedId;
            return (
              <div key={m.id} className="flex items-center justify-between gap-3 py-3">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  onClick={() => {
                    setSelectedId(m.id);
                    setPickerOpen(false);
                  }}
                >
                  <TeamShield name={m.team_a} size="md" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-fg">
                      {m.title}
                      {isSelected && (
                        <span className="ml-2 rounded-full bg-sage px-2 py-0.5 text-[10px] font-semibold text-accent">
                          Shown
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-muted tnum">
                      {m.score.runs}/{m.score.wickets} ({m.score.overs} ov) · Inn {m.innings}
                    </p>
                  </div>
                </button>
                <Link
                  to={`/match/${m.id}`}
                  className="inline-flex min-h-[38px] shrink-0 items-center rounded-full border border-sage2 bg-sage px-3 text-xs font-semibold text-accent"
                  onClick={() => setPickerOpen(false)}
                >
                  Open
                </Link>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-center text-[11px] text-muted">
          Every fixture runs independently with its own squad, feed, chat and rankings.
        </p>
      </Sheet>

      <BottomNav />
    </div>
  );
}

export { PageShell, ConnectionLabel, EmptyState };
