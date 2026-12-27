import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../api';
import { useAuth } from '../auth';
import { ErrorState, LeaderboardList, PageShell, Skeleton } from '../components';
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

  return (
    <PageShell>
      <section className="mb-3">
        <h1 className="text-2xl font-extrabold tracking-tight">Leaderboard</h1>
        <p className="mt-1 text-xs text-muted">Demo match · all-time points across cycles · free points only</p>
      </section>
      {error && !entries && <ErrorState message={error} onRetry={() => void load()} />}
      {!entries && !error && (
        <div className="card space-y-3 p-4" role="status" aria-label="Loading leaderboard">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-11 w-full" />
          ))}
        </div>
      )}
      {entries && (
        <div className="card p-2">
          <LeaderboardList entries={entries} currentUserId={user?.id} />
        </div>
      )}
    </PageShell>
  );
}
