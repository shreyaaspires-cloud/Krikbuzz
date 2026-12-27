import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, apiClient } from '../api';
import { useAuth } from '../auth';
import { Avatar, ErrorState, PageShell, Skeleton } from '../components';
import type { Prediction, ProfileResponse } from '../types';
import { formatTime } from '../utils';

function resultLabel(p: Prediction): string {
  if (p.status === 'void') return 'Void';
  if (p.status === 'pending') return 'Pending';
  if (p.points === 10) return 'Exact +10';
  if (p.points === 3) return 'Adjacent +3';
  return 'Missed 0';
}

export function PredictionHistoryList({ history, limit = 20 }: { history: Prediction[]; limit?: number }) {
  if (history.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line p-5 text-center text-sm text-muted">
        No predictions yet.{' '}
        <Link to="/match/demo?tab=predict" className="font-semibold text-accent hover:underline">
          Predict the next over
        </Link>
      </div>
    );
  }
  return (
    <ul className="divide-y divide-line/60">
      {history.slice(0, limit).map((p) => (
        <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium tnum">
              Cycle {p.cycle} · Inn {p.innings} · Over {p.over}
            </p>
            <p className="mt-0.5 text-xs text-muted tnum">
              Predicted {p.bucket}
              {p.status === 'scored' && p.over_runs !== null ? ` · ${p.over_runs} runs in over` : ''}
              {p.created_at ? ` · ${formatTime(p.created_at)}` : ''}
            </p>
          </div>
          <span
            className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
              p.status === 'scored' && (p.points ?? 0) > 0
                ? 'bg-accent/15 text-accent'
                : p.status === 'void'
                  ? 'bg-[#1B2B26] text-muted'
                  : p.status === 'pending'
                    ? 'bg-[#3A3220] text-[#F2C14E]'
                    : 'bg-[#1B2B26] text-muted'
            }`}
          >
            {resultLabel(p)}
          </span>
        </li>
      ))}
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
        <h1 className="text-2xl font-extrabold tracking-tight">Profile</h1>
        <div className="card mt-4 p-6 text-center">
          <p className="text-sm text-muted">Log in to see your points, accuracy and prediction history.</p>
          <div className="mt-4 flex justify-center gap-2">
            <Link to="/login?next=%2Fprofile" className="btn-primary">
              Log in
            </Link>
            <Link to="/signup?next=%2Fprofile" className="btn-ghost">
              Create account
            </Link>
          </div>
        </div>
      </PageShell>
    );
  }

  const stats = profile?.stats;

  return (
    <PageShell>
      <section className="card p-5">
        <div className="flex items-center gap-4">
          <Avatar name={user.name} size="lg" />
          <div className="min-w-0">
            <h1 className="truncate text-xl font-extrabold tracking-tight">{user.name}</h1>
            <p className="truncate text-sm text-muted">{user.email}</p>
            <span className="mt-1 inline-block rounded-full border border-line bg-card2 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted">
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
          <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4" role="status" aria-label="Loading stats">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-20 w-full" />
            ))}
          </div>
        )}
        {stats && (
          <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { label: 'Total points', value: stats.points },
              { label: 'Predictions', value: stats.predictions_total },
              { label: 'Accuracy', value: `${stats.accuracy}%` },
              { label: 'Exact hits', value: stats.exact },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-line bg-card2 px-3 py-3">
                <p className="text-[11px] text-muted">{item.label}</p>
                <p className="mt-1 text-xl font-bold tnum">{item.value}</p>
              </div>
            ))}
          </div>
        )}
        {stats && (
          <p className="mt-2 text-[11px] text-muted">
            Accuracy = share of scored predictions that earned points (exact +10 or adjacent +3). Void overs are excluded.
          </p>
        )}
      </section>

      <section className="card mt-4 p-4">
        <h2 className="text-sm font-bold">Prediction history</h2>
        <div className="mt-2">
          {profile ? (
            <PredictionHistoryList history={profile.history} />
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
          Admin account: open the live match to use the “Simulate ball” control.
        </p>
      )}

      <button
        type="button"
        className="btn-ghost mt-4 w-full"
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
