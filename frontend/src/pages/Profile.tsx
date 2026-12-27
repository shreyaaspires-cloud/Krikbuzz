import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, apiClient } from '../api';
import { useAuth } from '../auth';
import { Avatar, ErrorState, PageShell, Skeleton } from '../components';
import type { Prediction, ProfileResponse } from '../types';
import { formatTime, predictionStateInfo } from '../utils';

export function PredictionHistoryList({ history, limit = 20 }: { history: Prediction[]; limit?: number }) {
  if (history.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-line bg-card2/50 p-5 text-center text-sm text-muted">
        No predictions yet.{' '}
        <Link to="/match/demo?tab=predict" className="font-semibold text-accent hover:underline">
          Predict the next over
        </Link>
      </div>
    );
  }
  return (
    <ul className="divide-y divide-line/60">
      {history.slice(0, limit).map((p) => {
        const info = predictionStateInfo(p);
        return (
          <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-fg tnum">
                Cycle {p.cycle} · Inn {p.innings} · Over {p.over}
              </p>
              <p className="mt-0.5 text-xs text-muted tnum">
                Picked {p.bucket.replace('-', '–')}
                {p.status === 'scored' && p.over_runs !== null ? ` · ${p.over_runs} run${p.over_runs === 1 ? '' : 's'} scored` : ''}
                {p.created_at ? ` · ${formatTime(p.created_at)}` : ''}
              </p>
            </div>
            <span className={`badge shrink-0 ${info.className}`} title={info.label}>
              {info.short}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export default function ProfilePage() {
  const { user, token, logout } = useAuth();
  const navigate = useNavigate();
  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const data = await apiClient.me(token);
      setProfile(data);
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        logout();
      } else {
        setError((err as any)?.message || 'Could not load your profile.');
      }
    } finally {
      setLoading(false);
    }
  }, [token, logout]);

  useEffect(() => {
    if (token) void load();
    else setProfile(null);
  }, [token, load]);

  if (!user) {
    return (
      <PageShell>
        <section>
          <h1 className="text-2xl font-extrabold tracking-tight text-fg">Profile</h1>
          <div className="card mt-4 p-6 text-center">
            <p className="text-sm text-muted">Log in to view your points, accuracy and prediction history.</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Link to="/login?next=%2Fprofile" className="btn-primary">
                Log in
              </Link>
              <Link to="/signup?next=%2Fprofile" className="btn-ghost">
                Create account
              </Link>
            </div>
          </div>
        </section>
      </PageShell>
    );
  }

  const stats = profile?.stats;

  return (
    <PageShell>
      <section className="card p-5" aria-label="Account summary">
        <div className="flex items-center gap-4">
          <Avatar name={user.name} size="lg" highlight />
          <div className="min-w-0">
            <h1 className="truncate text-xl font-extrabold tracking-tight text-fg">{user.name}</h1>
            <p className="truncate text-sm text-muted">{user.email}</p>
            <span className="mt-1.5 inline-flex rounded-full border border-line bg-card2 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted">
              {user.role === 'admin' ? 'Admin' : 'Fan'}
            </span>
          </div>
        </div>

        {error && (
          <div className="mt-4">
            <ErrorState message={error} onRetry={() => void load()} />
          </div>
        )}

        {!profile && !error && loading && (
          <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4" role="status" aria-label="Loading profile stats">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-20 w-full" />
            ))}
          </div>
        )}

        {stats && (
          <>
            <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl border border-accent/25 bg-accent/10 px-3 py-3">
                <p className="text-[11px] font-medium text-muted">Total points</p>
                <p className="mt-1 text-2xl font-extrabold text-accent tnum">{stats.points}</p>
              </div>
              <div className="rounded-xl border border-line bg-card2 px-3 py-3">
                <p className="text-[11px] font-medium text-muted">Predictions</p>
                <p className="mt-1 text-2xl font-extrabold text-fg tnum">{stats.predictions_total}</p>
              </div>
              <div className="rounded-xl border border-line bg-card2 px-3 py-3">
                <p className="text-[11px] font-medium text-muted">Accuracy</p>
                <p className="mt-1 text-2xl font-extrabold text-fg tnum">
                  {stats.predictions_scored > 0 ? `${stats.accuracy}%` : '—'}
                </p>
              </div>
              <div className="rounded-xl border border-line bg-card2 px-3 py-3">
                <p className="text-[11px] font-medium text-muted">Exact hits</p>
                <p className="mt-1 text-2xl font-extrabold text-fg tnum">{stats.exact}</p>
              </div>
            </div>

            <p className="mt-2.5 text-[11px] leading-relaxed text-muted tnum">
              {stats.predictions_scored} scored · {stats.predictions_pending} pending · {stats.predictions_void} voided.
              {' '}Accuracy is the share of scored predictions earning points (exact +10 or adjacent +3); voided overs are excluded.
            </p>
          </>
        )}
      </section>

      <section className="card mt-4 p-4 sm:p-5" aria-label="Prediction history">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-fg">Prediction history</h2>
          <Link to="/match/demo?tab=predict" className="text-xs font-semibold text-accent hover:underline">
            Predict next over
          </Link>
        </div>
        <div className="mt-2">
          {profile ? (
            <PredictionHistoryList history={profile.history} />
          ) : error ? (
            <p className="py-4 text-center text-xs text-muted">Retry above to load your history.</p>
          ) : (
            <div className="space-y-2" aria-hidden="true">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          )}
        </div>
      </section>

      {user.role === 'admin' && (
        <p className="mt-3 text-center text-xs text-muted">
          Admin account: open the{' '}
          <Link to="/match/demo" className="font-semibold text-accent hover:underline">
            live match
          </Link>{' '}
          to use the Simulate ball control.
        </p>
      )}

      <button
        type="button"
        className="btn-danger-ghost mt-4 w-full"
        onClick={() => {
          logout();
          navigate('/');
        }}
      >
        Log out
      </button>
    </PageShell>
  );
}
