import { useEffect, useRef, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from './auth';
import type { Ball, InningsSummary, LeaderEntry, Snapshot } from './types';
import {
  CHIP_CLASS,
  chipFor,
  formatTime,
  initials,
  statusClass,
  statusText,
  teamShort,
} from './utils';

export function Logo({ small = false }: { small?: boolean }) {
  return (
    <Link to="/" className="flex items-center gap-2" aria-label="Krikbuzz Live home">
      <span className="relative inline-flex h-8 w-8 items-center justify-center rounded-xl bg-accent/15 text-accent">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
          <circle cx="12" cy="12" r="8" />
          <path d="M8.5 5.5c2.2 3.4 2.2 9.6 0 13M15.5 5.5c-2.2 3.4-2.2 9.6 0 13" strokeLinecap="round" />
        </svg>
      </span>
      <span className={small ? 'text-base font-extrabold tracking-tight' : 'text-lg font-extrabold tracking-tight'}>
        krikbuzz<span className="text-accent">·live</span>
      </span>
    </Link>
  );
}

export function TopBar() {
  const { user } = useAuth();
  const location = useLocation();
  return (
    <header className="sticky top-0 z-30 border-b border-line/70 bg-bg/90 backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 px-4">
        <Logo />
        <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
          {[
            { to: '/', label: 'Home' },
            { to: '/match/demo', label: 'Match' },
            { to: '/leaderboard', label: 'Leaderboard' },
            { to: '/profile', label: 'Profile' },
          ].map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  isActive || (item.to === '/match/demo' && location.pathname.startsWith('/match'))
                    ? 'bg-accent/10 text-accent'
                    : 'text-muted hover:text-fg'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        {user ? (
          <Link to="/profile" className="flex items-center gap-2 rounded-full border border-line bg-card py-1 pl-1 pr-3 text-sm font-semibold hover:border-accent/50">
            <Avatar name={user.name} size="sm" />
            <span className="max-w-[110px] truncate">{user.name.split(' ')[0]}</span>
          </Link>
        ) : (
          <Link to="/login" className="btn-ghost !min-h-[40px] !py-1.5 text-sm">
            Log in
          </Link>
        )}
      </div>
    </header>
  );
}

export function BottomNav() {
  const items = [
    {
      to: '/',
      label: 'Home',
      icon: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M4 11.5 12 4l8 7.5M6.5 10v9h11v-9" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ),
    },
    {
      to: '/leaderboard',
      label: 'Leaderboard',
      icon: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M7 4h10v5a5 5 0 0 1-10 0V4ZM12 14v4M8.5 20h7M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ),
    },
    {
      to: '/profile',
      label: 'Profile',
      icon: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="8" r="3.5" />
          <path d="M5 20c1.4-3.6 4-5 7-5s5.6 1.4 7 5" strokeLinecap="round" />
        </svg>
      ),
    },
  ];
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      aria-label="Bottom navigation"
    >
      <div className="mx-auto flex max-w-md">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) => `nav-link ${isActive ? 'text-accent' : 'text-muted hover:text-fg'}`}
          >
            {item.icon}
            <span>{item.label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

export function PageShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-[100dvh]">
      <TopBar />
      <main className={`mx-auto w-full ${wide ? 'max-w-6xl' : 'max-w-2xl'} px-4 pb-28 pt-4 lg:pb-10`}>{children}</main>
      <BottomNav />
    </div>
  );
}

export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  const cls = size === 'sm' ? 'h-7 w-7 text-[11px]' : size === 'lg' ? 'h-16 w-16 text-xl' : 'h-9 w-9 text-xs';
  return (
    <span className={`inline-flex shrink-0 items-center justify-center rounded-full bg-accent/15 font-bold text-accent ${cls}`} aria-hidden="true">
      {initials(name)}
    </span>
  );
}

export function BallChip({ ball, size = 'md' }: { ball: Pick<Ball, 'wicket' | 'extra_type' | 'runs_bat'>; size?: 'sm' | 'md' }) {
  const chip = chipFor(ball);
  return (
    <span className={`${CHIP_CLASS[chip.tone]} ${size === 'sm' ? '!h-6 !min-w-6 !text-[10px]' : ''}`} title={chip.label} aria-label={chip.label}>
      {chip.text}
    </span>
  );
}

export function AiSparkle({ label = 'AI' }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-ai/40 bg-aibg px-2 py-0.5 text-[10px] font-semibold text-[#C4B5FD]" title="Written by the AI model">
      <svg viewBox="0 0 24 24" className="h-3 w-3" fill="currentColor" aria-hidden="true">
        <path d="M12 2l1.8 5.7L19.5 9l-5.7 1.8L12 16.5l-1.8-5.7L4.5 9l5.7-1.3L12 2zm6.5 12l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9.9-2.6z" />
      </svg>
      {label}
    </span>
  );
}

export function LiveBadge({ status }: { status: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${statusClass(status)}`} role="status" aria-live="polite">
      <span className={`h-1.5 w-1.5 rounded-full ${status === 'live' ? 'animate-pulse bg-accent' : 'bg-[#F2C14E]'}`} aria-hidden="true" />
      {statusText(status)}
    </span>
  );
}

export function MachineBadge({ status }: { status: string }) {
  if (status === 'live') return null;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${statusClass(status)}`} role="status" aria-live="polite">
      {statusText(status)}
    </span>
  );
}

/** Compact score strip that stays visible on every match tab. */
export function ScoreStrip({ snapshot, live = true }: { snapshot: Snapshot; live?: boolean }) {
  const s = snapshot.score;
  const battingShort = teamShort(snapshot.batting_team_name);
  return (
    <section className="card overflow-hidden" aria-label="Live score">
      <div className="flex items-center justify-between gap-2 border-b border-line/70 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-accent/15 text-[9px] font-bold text-accent">
            {battingShort}
          </span>
          <span className="truncate">{snapshot.batting_team_name} batting</span>
          <span className="rounded bg-card2 px-1.5 py-0.5 text-[10px] text-muted">Inn {snapshot.innings}</span>
          {snapshot.free_hit && <span className="rounded bg-[#3A3220] px-1.5 py-0.5 text-[10px] font-semibold text-[#F2C14E]">Free hit</span>}
        </div>
        <LiveBadge status={live ? 'live' : 'offline'} />
      </div>
      <div className="flex items-end justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <p className="text-sm text-muted">{snapshot.title}</p>
          <p className="mt-0.5 flex items-baseline gap-2" aria-live="polite">
            <span className="text-3xl font-extrabold tracking-tight tnum sm:text-4xl">
              {s.runs}/{s.wickets}
            </span>
            <span className="text-sm text-muted tnum">({s.overs} ov)</span>
          </p>
        </div>
        <div className="text-right text-xs text-muted">
          <p>
            CRR <span className="font-semibold text-fg tnum">{s.run_rate.toFixed(2)}</span>
          </p>
          {snapshot.innings === 2 && snapshot.target !== null && (
            <p className="mt-0.5">
              Target <span className="font-semibold text-fg tnum">{snapshot.target}</span>
            </p>
          )}
        </div>
      </div>
      {snapshot.innings === 2 && snapshot.target !== null && snapshot.runs_needed !== null && (
        <div className="border-t border-line/70 bg-card2 px-4 py-2 text-xs">
          <span className="text-muted">{snapshot.batting_team_name} need </span>
          <span className="font-semibold text-fg tnum">{snapshot.runs_needed}</span>
          <span className="text-muted"> from </span>
          <span className="font-semibold text-fg tnum">{snapshot.balls_remaining}</span>
          <span className="text-muted"> balls</span>
          {snapshot.required_rate !== null && (
            <>
              <span className="text-muted"> · Required rate </span>
              <span className="font-semibold text-accent tnum">{snapshot.required_rate.toFixed(2)}</span>
            </>
          )}
        </div>
      )}
    </section>
  );
}

export function BallFeedItem({ ball }: { ball: Ball }) {
  return (
    <li className="flex gap-3 border-b border-line/50 px-1 py-3 last:border-b-0">
      <div className="flex w-12 shrink-0 flex-col items-center gap-1">
        <BallChip ball={ball} />
        <span className="text-[10px] text-muted tnum">{ball.over - 1}.{ball.ball === 0 ? 0 : ball.ball}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="font-semibold">{ball.batter}</span>
          {ball.wicket && <span className="rounded bg-wicketbg px-1.5 py-0.5 text-[10px] font-bold text-wicket">WICKET · {ball.wicket_type}</span>}
          {ball.extra_type === 'wide' && <span className="text-[11px] text-[#F2C14E]">wide</span>}
          {ball.extra_type === 'no_ball' && <span className="text-[11px] text-[#F2C14E]">{ball.free_hit ? 'free hit' : 'no ball'}</span>}
          {ball.commentary_status === 'ai' && <AiSparkle />}
        </div>
        <p className="mt-1 text-sm leading-relaxed text-muted">{ball.commentary || `${ball.runs} run${ball.runs === 1 ? '' : 's'}.`}</p>
      </div>
    </li>
  );
}

export function SummaryCard({ summary }: { summary: InningsSummary }) {
  return (
    <div className="rounded-2xl border border-ai/30 bg-aibg/50 p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[#DDD6FE]">
          Innings {summary.innings} summary
          {summary.batting_team_name ? ` · ${summary.batting_team_name}` : ''}
        </h3>
        <span className="text-[10px] font-semibold uppercase tracking-wide text-[#A78BFA]">Cycle {summary.cycle}</span>
      </div>
      {(summary.runs !== undefined && summary.runs !== null) && (
        <p className="mt-1 text-xs text-muted tnum">
          {summary.runs}/{summary.wickets} in {summary.overs} overs
        </p>
      )}
      <ul className="mt-2 space-y-1.5 text-sm text-fg/90">
        {summary.highlights.map((h, idx) => (
          <li key={idx} className="flex gap-2">
            <span className="text-ai" aria-hidden="true">✦</span>
            <span>{h.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}

export function ScoreSkeleton() {
  return (
    <div className="space-y-3" aria-label="Loading match" role="status">
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="card p-6 text-center" role="alert">
      <p className="text-sm text-fg">{message}</p>
      {onRetry && (
        <button type="button" className="btn-primary mt-4" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-line p-6 text-center">
      <p className="text-sm font-medium text-fg">{title}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

export function LoginGate({ message }: { message: string }) {
  const location = useLocation();
  const next = encodeURIComponent(`${location.pathname}${location.search}`);
  return (
    <div className="rounded-2xl border border-line bg-card2 p-4 text-center">
      <p className="text-sm text-muted">{message}</p>
      <div className="mt-3 flex justify-center gap-2">
        <Link to={`/login?next=${next}`} className="btn-primary">
          Log in
        </Link>
        <Link to={`/signup?next=${next}`} className="btn-ghost">
          Create account
        </Link>
      </div>
    </div>
  );
}

export function LeaderboardList({ entries, currentUserId }: { entries: LeaderEntry[]; currentUserId?: string }) {
  if (entries.length === 0) {
    return <EmptyState title="No points yet." hint="Predict the next over to get on the board." />;
  }
  return (
    <ol className="divide-y divide-line/60">
      {entries.map((entry) => {
        const isYou = currentUserId && entry.user_id === currentUserId;
        return (
          <li
            key={entry.user_id}
            className={`flex items-center gap-3 rounded-xl px-3 py-2.5 ${isYou ? 'border border-accent/40 bg-accent/10' : ''}`}
          >
            <span className={`w-6 text-center text-sm font-bold tnum ${entry.rank <= 3 ? 'text-accent' : 'text-muted'}`}>
              {entry.rank}
            </span>
            <Avatar name={entry.name} size="sm" />
            <span className="min-w-0 flex-1 truncate text-sm font-medium">
              {entry.name}
              {isYou && <span className="ml-2 rounded bg-accent px-1.5 py-0.5 text-[10px] font-bold text-[#04150E]">You</span>}
            </span>
            <span className="text-sm font-bold tnum">{entry.points}</span>
            <span className="text-[10px] text-muted">pts</span>
          </li>
        );
      })}
    </ol>
  );
}

export function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="presentation">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-line bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-base font-bold">{title}</h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-line text-muted hover:text-fg"
            aria-label="Close"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function TimeStamp({ iso }: { iso: string }) {
  return <span className="text-[11px] text-muted tnum">{formatTime(iso)}</span>;
}
