import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../api';
import {
  BottomNav,
  EmptyState,
  ErrorState,
  LiveBadge,
  PageShell,
  Skeleton,
  TeamBadge,
  TopBar,
} from '../components';
import type { MatchSummary } from '../types';

function MatchCard({ match }: { match: MatchSummary }) {
  const s = match.score;
  const status = match.status === 'live' ? 'live' : 'offline';
  return (
    <article className="card overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted">
          <span className="truncate font-semibold text-fg/90">Cycle {match.cycle}</span>
          <span aria-hidden="true">·</span>
          <span className="shrink-0">Innings {match.innings}</span>
        </div>
        <LiveBadge status={status} />
      </div>

      <div className="p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <TeamBadge name={match.team_a} />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-fg sm:text-base">{match.team_a}</p>
              <p className="text-[11px] text-muted">vs {match.team_b}</p>
            </div>
          </div>
          <TeamBadge name={match.team_b} />
        </div>

        <div className="mt-5 flex flex-wrap items-end justify-between gap-4 border-t border-line/70 pt-4">
          <div>
            <p className="section-label">Current score</p>
            <p className="mt-1 flex items-baseline gap-2" aria-live="polite">
              <span className="score-display text-[40px] sm:text-5xl">
                {s.runs}/{s.wickets}
              </span>
              <span className="text-sm font-medium text-muted tnum">({s.overs} ov)</span>
            </p>
          </div>
          <div className="flex gap-4 text-right sm:gap-5">
            <div>
              <p className="section-label">CRR</p>
              <p className="mt-1 text-lg font-extrabold text-fg tnum">{s.run_rate.toFixed(2)}</p>
            </div>
            {s.target !== null ? (
              <div className="border-l border-line pl-4 sm:pl-5">
                <p className="section-label">Target</p>
                <p className="mt-1 text-lg font-extrabold text-accent tnum">{s.target}</p>
              </div>
            ) : (
              <div className="border-l border-line pl-4 sm:pl-5">
                <p className="section-label">Open</p>
                <p className="mt-1 text-lg font-extrabold text-fg tnum">
                  {match.predictionTarget ? `Ov ${match.predictionTarget.over}` : '—'}
                </p>
              </div>
            )}
          </div>
        </div>

        <Link to={`/match/${match.id}`} className="btn-primary mt-5 w-full">
          Watch Live
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
            <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </Link>
      </div>
    </article>
  );
}

export function QuickLinks({ matchId }: { matchId: string }) {
  const items = [
    {
      to: `/match/${matchId}?tab=predict`,
      title: 'Predict the next over',
      hint: '0–5, 6–10 or 11+ runs',
      icon: (
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M4 19V11M10 19V5M16 19v-7M22 19H2" strokeLinecap="round" />
        </svg>
      ),
    },
    {
      to: `/match/${matchId}?tab=chat`,
      title: 'Fan Chat',
      hint: 'Moderated live room',
      icon: (
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M4 6h16v10H9l-5 4V6z" strokeLinejoin="round" />
        </svg>
      ),
    },
    {
      to: '/leaderboard',
      title: 'Leaderboard',
      hint: 'Top fan predictors',
      icon: (
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M4 20h16M7 20v-7M12 20V6M17 20v-10" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ),
    },
  ];
  return (
    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-2.5">
      {items.map((item) => (
        <Link
          key={item.title}
          to={item.to}
          className="card flex min-h-[60px] items-center gap-3 px-3.5 py-3 transition-colors hover:border-line2 hover:bg-elevated sm:min-h-[96px] sm:flex-col sm:items-start sm:justify-between sm:p-4"
        >
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/10 text-accent">
            {item.icon}
          </span>
          <div className="min-w-0">
            <span className="block truncate text-sm font-semibold leading-tight text-fg">{item.title}</span>
            <span className="mt-0.5 block truncate text-xs text-muted">{item.hint}</span>
          </div>
        </Link>
      ))}
    </div>
  );
}

export default function HomePage() {
  const [matches, setMatches] = useState<MatchSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiClient.matches();
      setMatches(res.matches);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Could not load matches.');
    }
  }, []);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 8000);
    return () => window.clearInterval(id);
  }, [load]);

  const demo = matches?.find((m) => m.id === 'demo') ?? matches?.[0];

  return (
    <div className="min-h-[100dvh] bg-bg">
      <TopBar />
      <main className="mx-auto w-full max-w-3xl px-3.5 pb-24 pt-5 sm:px-4 lg:pb-12 lg:pt-8">
        <section className="mb-4 sm:mb-5">
          <h1 className="text-[26px] font-extrabold leading-tight tracking-[-0.025em] text-fg sm:text-4xl">
            Live cricket, right now.
          </h1>
          <p className="mt-1.5 text-sm text-muted">
            Ball-by-ball updates, next-over predictions, fan chat and match insights.
          </p>
        </section>

        {error && !matches && <ErrorState message={error} onRetry={() => void load()} />}

        {!matches && !error && (
          <div className="space-y-3" role="status" aria-label="Loading live match">
            <Skeleton className="h-60 w-full" />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Skeleton className="h-16 sm:h-24" />
              <Skeleton className="h-16 sm:h-24" />
              <Skeleton className="h-16 sm:h-24" />
            </div>
          </div>
        )}

        {matches && !demo && <EmptyState title="No live matches right now." hint="Check back soon." />}

        {demo && (
          <>
            <MatchCard match={demo} />
            <QuickLinks matchId={demo.id} />
            <footer className="mt-6 border-t border-line/60 pt-4 text-center text-[11px] leading-relaxed text-muted">
              Free points only — no wagering, entry fees or cash prizes. Fictional teams and live demo data.
            </footer>
          </>
        )}
      </main>
      <BottomNav />
    </div>
  );
}

export { PageShell };
