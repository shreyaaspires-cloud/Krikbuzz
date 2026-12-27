import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../api';
import { EmptyState, ErrorState, LiveBadge, PageShell, Skeleton, TopBar, BottomNav } from '../components';
import type { MatchSummary } from '../types';

function MatchCard({ match }: { match: MatchSummary }) {
  const s = match.score;
  return (
    <article className="card relative overflow-hidden">
      <div className="absolute -right-14 -top-14 h-44 w-44 rounded-full bg-accent/10 blur-2xl" aria-hidden="true" />
      <div className="relative p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-muted">
            <span className="rounded-md bg-accent/15 px-2 py-1 font-bold uppercase tracking-wide text-accent">Live</span>
            <span>Cycle {match.cycle} · Innings {match.innings}</span>
          </div>
          <LiveBadge status="live" />
        </div>
        <h2 className="mt-3 text-lg font-bold tracking-tight">{match.title}</h2>
        <div className="mt-3 flex items-end justify-between gap-3">
          <div>
            <p className="text-xs text-muted">Score</p>
            <p className="mt-0.5 text-4xl font-extrabold tracking-tight tnum">
              {s.runs}/{s.wickets}
            </p>
            <p className="mt-1 text-xs text-muted tnum">({s.overs} overs) · CRR {s.run_rate.toFixed(2)}</p>
          </div>
          <div className="text-right text-xs text-muted">
            {s.target !== null ? (
              <>
                <p>
                  Target <span className="font-semibold text-fg tnum">{s.target}</span>
                </p>
                <p className="mt-1">Second innings in progress</p>
              </>
            ) : (
              <>
                <p>First innings</p>
                <p className="mt-1">Next target: over {match.predictionTarget?.over ?? '—'}</p>
              </>
            )}
          </div>
        </div>
        <Link to={`/match/${match.id}`} className="btn-primary mt-4 w-full">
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
      title: 'Predict next over',
      hint: 'Free points, no entry fee',
      icon: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M4 19V9M10 19V5M16 19v-7M22 19H2" strokeLinecap="round" />
        </svg>
      ),
    },
    {
      to: `/match/${matchId}?tab=chat`,
      title: 'Fan Chat',
      hint: 'Talk with other fans',
      icon: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M4 6h16v10H9l-5 4V6z" strokeLinejoin="round" />
        </svg>
      ),
    },
    {
      to: '/leaderboard',
      title: 'Leaderboard',
      hint: 'Top predictors',
      icon: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M7 4h10v5a5 5 0 0 1-10 0V4ZM12 14v4M8.5 20h7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ),
    },
  ];
  return (
    <div className="mt-3 grid grid-cols-3 gap-2">
      {items.map((item) => (
        <Link key={item.title} to={item.to} className="card flex min-h-[92px] flex-col items-start gap-1 p-3 transition-colors hover:border-accent/40">
          <span className="text-accent">{item.icon}</span>
          <span className="text-xs font-semibold leading-tight">{item.title}</span>
          <span className="text-[10px] leading-tight text-muted">{item.hint}</span>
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
    <div className="min-h-[100dvh]">
      <TopBar />
      <main className="mx-auto w-full max-w-2xl px-4 pb-28 pt-5 lg:max-w-6xl lg:pb-10">
        <section className="mb-4">
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Live cricket, right now.</h1>
          <p className="mt-1.5 text-sm text-muted">
            Follow every ball, predict the next over, chat with fans and ask the match.
          </p>
        </section>

        {error && !matches && <ErrorState message={error} onRetry={() => void load()} />}

        {!matches && !error && (
          <div className="space-y-3" role="status" aria-label="Loading matches">
            <Skeleton className="h-56 w-full" />
            <div className="grid grid-cols-3 gap-2">
              <Skeleton className="h-24" />
              <Skeleton className="h-24" />
              <Skeleton className="h-24" />
            </div>
          </div>
        )}

        {matches && !demo && <EmptyState title="No live matches right now." hint="Check back soon." />}

        {demo && (
          <>
            <MatchCard match={demo} />
            <QuickLinks matchId={demo.id} />
            <p className="mt-4 text-center text-[11px] text-muted">
              Free points only. No money, wagering or prizes. Predictions, chat and Ask need a free account.
            </p>
          </>
        )}
      </main>
      <BottomNav />
    </div>
  );
}

export { PageShell };
