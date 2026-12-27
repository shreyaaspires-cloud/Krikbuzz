import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../api';
import { useAuth } from '../auth';
import { Avatar, ErrorState, LeaderboardList, PageShell, Skeleton } from '../components';
import type { LeaderEntry } from '../types';

export default function LeaderboardPage() {
  const { user } = useAuth();
  const [entries, setEntries] = useState<LeaderEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiClient.leaderboard('demo');
      setEntries(res.leaderboard);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Could not load the leaderboard.');
    }
  }, []);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 10000);
    return () => window.clearInterval(id);
  }, [load]);

  const topThree = entries ? entries.slice(0, 3) : [];
  const youEntry = user && entries ? entries.find((e) => e.user_id === user.id) : undefined;

  return (
    <PageShell>
      <section className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-fg">Leaderboard</h1>
          <p className="mt-1 text-xs text-muted">
            Demo match · cumulative free points across cycles
          </p>
        </div>
        <Link to="/match/demo?tab=predict" className="btn-ghost !min-h-[40px] !px-3.5 text-xs">
          Predict next over
        </Link>
      </section>

      {error && !entries && <ErrorState message={error} onRetry={() => void load()} />}

      {!entries && !error && (
        <div className="space-y-3" role="status" aria-label="Loading leaderboard">
          <div className="grid grid-cols-3 gap-2">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
          <div className="card space-y-2 p-3">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        </div>
      )}

      {entries && (
        <div className="space-y-3">
          {youEntry && (
            <div className="card flex items-center justify-between gap-3 border-accent/35 bg-accent/10 px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-extrabold text-[#05160E] tnum">
                  #{youEntry.rank}
                </span>
                <div className="min-w-0">
                  <p className="text-xs text-muted">Your position</p>
                  <p className="truncate text-sm font-bold text-fg">{youEntry.name}</p>
                </div>
              </div>
              <p className="shrink-0 text-right">
                <span className="text-xl font-extrabold text-accent tnum">{youEntry.points}</span>
                <span className="ml-1 text-[11px] text-muted">pts</span>
              </p>
            </div>
          )}

          {topThree.length >= 2 && (
            <div
              className={`grid gap-2 ${topThree.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}
              aria-label="Top ranked fans"
            >
              {topThree.map((entry) => {
                const isYou = Boolean(user && entry.user_id === user.id);
                const accentCls =
                  entry.rank === 1
                    ? 'border-warn/35 bg-warnbg/35'
                    : entry.rank === 2
                      ? 'border-line2 bg-card'
                      : 'border-line bg-card';
                return (
                  <div
                    key={entry.user_id}
                    className={`flex flex-col items-center rounded-2xl border px-2.5 py-3.5 text-center ${accentCls} ${isYou ? 'ring-1 ring-accent/40' : ''}`}
                  >
                    <span
                      className={`text-[10px] font-extrabold uppercase tracking-wider tnum ${
                        entry.rank === 1 ? 'text-warn' : 'text-muted'
                      }`}
                    >
                      #{entry.rank}
                    </span>
                    <div className="mt-2">
                      <Avatar name={entry.name} size="md" highlight={isYou} />
                    </div>
                    <p className="mt-2 w-full truncate text-xs font-semibold text-fg">
                      {entry.name.split(' ')[0]}
                      {isYou ? ' (You)' : ''}
                    </p>
                    <p className="mt-0.5 text-sm font-extrabold text-fg tnum">
                      {entry.points}
                      <span className="ml-0.5 text-[10px] font-normal text-muted">pts</span>
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          <div className="card p-2.5 sm:p-3">
            <LeaderboardList entries={entries} currentUserId={user?.id} />
          </div>

          <p className="text-center text-[11px] text-muted">
            Free points only. Ties are ordered by earliest account.
          </p>
        </div>
      )}
    </PageShell>
  );
}
