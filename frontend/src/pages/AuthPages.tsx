import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '../api';
import { useAuth } from '../auth';
import { Logo } from '../components';

function useNextPath(): string {
  const [params] = useSearchParams();
  const next = params.get('next') || '/';
  return next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

function ErrorBox({ message, retryUntil }: { message: string; retryUntil: number | null }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!retryUntil) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [retryUntil]);
  const remaining = retryUntil ? Math.max(0, Math.ceil((retryUntil - now) / 1000)) : 0;
  return (
    <div role="alert" className="rounded-xl border border-wicket/30 bg-wicketbg px-3.5 py-2.5 text-sm text-wicket">
      {message}
      {remaining > 0 && <span className="ml-1 font-semibold">Try again in {remaining}s.</span>}
    </div>
  );
}

function useAuthFormError() {
  const [error, setError] = useState<string | null>(null);
  const [retryUntil, setRetryUntil] = useState<number | null>(null);
  const handle = (err: unknown) => {
    if (err instanceof ApiError) {
      if (err.status === 429) {
        const secs = err.retryAfter ?? 30;
        setError('Too many attempts.');
        setRetryUntil(Date.now() + secs * 1000);
      } else {
        setError(err.message);
        setRetryUntil(null);
      }
    } else {
      setError('Something went wrong. Try again.');
      setRetryUntil(null);
    }
  };
  return { error, retryUntil, handle, clear: () => { setError(null); setRetryUntil(null); } };
}

export function LoginPage() {
  const { login, user } = useAuth();
  const navigate = useNavigate();
  const next = useNextPath();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const { error, retryUntil, handle, clear } = useAuthFormError();

  useEffect(() => {
    if (user) navigate(next, { replace: true });
  }, [user, next, navigate]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    clear();
    if (!email.trim() || !password) return handle(new ApiError(422, 'invalid', 'Enter your email and password.'));
    setBusy(true);
    try {
      await login(email.trim(), password);
      navigate(next, { replace: true });
    } catch (err) {
      handle(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-[100dvh] bg-bg px-4 py-8">
      <div className="mx-auto w-full max-w-md">
        <Logo />
        <div className="card mt-6 p-6">
          <h1 className="editorial-title text-[28px] text-fg">Welcome back</h1>
          <p className="mt-1 text-sm text-muted">Log in to predict overs, chat and ask the match.</p>
          <form className="mt-5 space-y-3.5" onSubmit={submit} noValidate>
            {error && <ErrorBox message={error} retryUntil={retryUntil} />}
            <label className="block text-sm font-medium text-fg">
              Email
              <input
                className="input mt-1"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />
            </label>
            <label className="block text-sm font-medium text-fg">
              Password
              <input
                className="input mt-1"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Your password"
                required
              />
            </label>
            <button type="submit" className="btn-primary w-full rounded-xl" disabled={busy}>
              {busy ? 'Logging in…' : 'Log in'}
            </button>
          </form>
          <p className="mt-4 text-center text-sm text-muted">
            New to Krikbuzz?{' '}
            <Link to={`/signup${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-semibold text-accent hover:underline">
              Create an account
            </Link>
          </p>
        </div>
        <p className="mt-4 text-center text-xs text-muted">
          <Link to="/" className="hover:text-fg">Back to live matches</Link>
        </p>
      </div>
    </div>
  );
}

export function SignupPage() {
  const { signup, user } = useAuth();
  const navigate = useNavigate();
  const next = useNextPath();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const { error, retryUntil, handle, clear } = useAuthFormError();

  useEffect(() => {
    if (user) navigate(next, { replace: true });
  }, [user, next, navigate]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    clear();
    if (name.trim().length < 1) return handle(new ApiError(422, 'invalid_name', 'Enter your name.'));
    if (password.length < 8) return handle(new ApiError(422, 'invalid_password', 'Password must be at least 8 characters.'));
    if (email.trim().length < 3) return handle(new ApiError(422, 'invalid_email', 'Enter a valid email address.'));
    setBusy(true);
    try {
      await signup(email.trim(), password, name.trim());
      navigate(next, { replace: true });
    } catch (err) {
      handle(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-[100dvh] bg-bg px-4 py-8">
      <div className="mx-auto w-full max-w-md">
        <Logo />
        <div className="card mt-6 p-6">
          <h1 className="editorial-title text-[28px] text-fg">Create your account</h1>
          <p className="mt-1 text-sm text-muted">Free points only — no wagering or entry fees.</p>
          <form className="mt-5 space-y-3.5" onSubmit={submit} noValidate>
            {error && <ErrorBox message={error} retryUntil={retryUntil} />}
            <label className="block text-sm font-medium text-fg">
              Name
              <input
                className="input mt-1"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your display name"
                maxLength={60}
                required
              />
            </label>
            <label className="block text-sm font-medium text-fg">
              Email
              <input
                className="input mt-1"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                maxLength={254}
                required
              />
            </label>
            <label className="block text-sm font-medium text-fg">
              Password
              <input
                className="input mt-1"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                minLength={8}
                maxLength={128}
                required
              />
            </label>
            <button type="submit" className="btn-primary w-full rounded-xl" disabled={busy}>
              {busy ? 'Creating account…' : 'Create account'}
            </button>
          </form>
          <p className="mt-4 text-center text-sm text-muted">
            Already have an account?{' '}
            <Link to={`/login${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-semibold text-accent hover:underline">
              Log in
            </Link>
          </p>
        </div>
        <p className="mt-4 text-center text-xs text-muted">
          <Link to="/" className="hover:text-fg">Back to live matches</Link>
        </p>
      </div>
    </div>
  );
}
