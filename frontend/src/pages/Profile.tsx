import { useCallback, useEffect, useMemo, useState } from 'react';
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

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

/** Opt-in Wicket Web Push. Never requests permission on mount; only on the explicit button press. */
function WicketPushCard() {
  const supported = useMemo(
    () =>
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window,
    [],
  );
  const [server, setServer] = useState<{ enabled: boolean; public_key: string | null } | null>(null);
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .pushConfig()
      .then((cfg) => {
        if (!cancelled) setServer(cfg);
      })
      .catch(() => {
        if (!cancelled) setServer({ enabled: false, public_key: null });
      });
    if (supported) {
      navigator.serviceWorker
        .getRegistration()
        .then(async (reg) => {
          const sub = reg ? await reg.pushManager.getSubscription() : null;
          if (!cancelled) setSubscribed(Boolean(sub));
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [supported]);

  async function enable() {
    if (!supported || !server?.enabled || !server.public_key) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setError('Notifications were not allowed. Allow them in your browser site settings, then try again.');
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      const sub =
        existing ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(server.public_key) as BufferSource,
        }));
      const json: any = sub.toJSON();
      if (!json?.endpoint || !json?.keys?.p256dh || !json?.keys?.auth) {
        throw new Error('The browser did not return a complete push subscription.');
      }
      await apiClient.pushSubscribe({
        endpoint: json.endpoint,
        keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
      });
      setSubscribed(true);
      setMessage('Wicket alerts are on for this browser.');
    } catch (err) {
      setError((err as any)?.message || 'Could not turn on wicket alerts.');
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        try {
          await apiClient.pushUnsubscribe(sub.endpoint);
        } catch {
          // still remove the browser subscription
        }
        await sub.unsubscribe();
      }
      setSubscribed(false);
      setMessage('Wicket alerts are off for this browser.');
    } catch (err) {
      setError((err as any)?.message || 'Could not turn off wicket alerts.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card mt-4 p-4 sm:p-5" aria-label="Wicket alerts">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-fg">Wicket alerts</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Get a Web Push notification on this device when a wicket falls in the demo match. We never ask for
            notification permission when the page loads.
          </p>
        </div>
        {subscribed && (
          <span className="shrink-0 rounded-full border border-accent/35 bg-accent/12 px-2.5 py-0.5 text-[10px] font-semibold text-accent">
            On
          </span>
        )}
      </div>

      {error && (
        <p className="mt-2.5 text-xs text-[#FFB4B6]" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="mt-2.5 text-xs text-accent" role="status">
          {message}
        </p>
      )}

      <div className="mt-3">
        {!supported ? (
          <p className="text-xs text-muted">
            This browser does not support Web Push here. On iPhone or iPad, add Krikbuzz to the Home Screen first.
          </p>
        ) : server === null ? (
          <p className="text-xs text-muted">Checking availability…</p>
        ) : !server.enabled ? (
          <p className="text-xs text-muted">
            Wicket alerts are not configured on this server yet. An administrator needs to set the VAPID keys.
          </p>
        ) : subscribed ? (
          <button type="button" className="btn-ghost !min-h-[40px] !px-3.5 text-xs" onClick={() => void disable()} disabled={busy}>
            {busy ? 'Turning off…' : 'Turn off wicket alerts'}
          </button>
        ) : (
          <button type="button" className="btn-primary !min-h-[40px] !px-3.5 text-xs" onClick={() => void enable()} disabled={busy}>
            {busy ? 'Turning on…' : 'Turn on wicket alerts'}
          </button>
        )}
      </div>
    </section>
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

      <WicketPushCard />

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
