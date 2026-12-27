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
  teamBadgeTone,
  teamShort,
} from './utils';

export function Logo({ small = false }: { small?: boolean }) {
  return (
    <Link to="/" className="flex shrink-0 items-center gap-2 rounded-lg focus-visible:outline-offset-4" aria-label="Krikbuzz Live home">
      <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-accent/25 bg-accent/12 text-accent">
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
          <circle cx="12" cy="12" r="8" />
          <path d="M8.5 5.5c2.2 3.4 2.2 9.6 0 13M15.5 5.5c-2.2 3.4-2.2 9.6 0 13" strokeLinecap="round" />
        </svg>
      </span>
      <span className={small ? 'text-[15px] font-extrabold tracking-tight text-fg' : 'text-[17px] font-extrabold tracking-tight text-fg'}>
        Krikbuzz<span className="text-accent"> Live</span>
      </span>
    </Link>
  );
}

export function TopBar() {
  const { user } = useAuth();
  const location = useLocation();
  const navItems = [
    { to: '/', label: 'Home', active: location.pathname === '/' },
    { to: '/match/demo', label: 'Match', active: location.pathname.startsWith('/match') },
    { to: '/leaderboard', label: 'Leaderboard', active: location.pathname === '/leaderboard' },
    { to: '/profile', label: 'Profile', active: location.pathname === '/profile' },
  ];
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 px-4">
        <Logo />
        <nav className="hidden items-center gap-1 lg:flex" aria-label="Main navigation">
          {navItems.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              aria-current={item.active ? 'page' : undefined}
              className={`inline-flex min-h-[40px] items-center rounded-lg px-3.5 text-sm font-medium transition-colors ${
                item.active
                  ? 'bg-accent/12 text-accent'
                  : 'text-muted hover:bg-card hover:text-fg'
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        {user ? (
          <Link
            to="/profile"
            className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-full border border-line bg-card py-1 pl-1 pr-3 text-sm font-semibold text-fg transition-colors hover:border-line2"
            aria-label={`Profile for ${user.name}`}
          >
            <Avatar name={user.name} size="sm" />
            <span className="max-w-[96px] truncate sm:max-w-[130px]">{user.name.split(' ')[0]}</span>
          </Link>
        ) : (
          <Link to="/login" className="btn-ghost !min-h-[40px] shrink-0 !px-3.5 !py-1.5 text-sm">
            Log in
          </Link>
        )}
      </div>
    </header>
  );
}

export function BottomNav() {
  const location = useLocation();
  const items = [
    {
      to: '/',
      label: 'Home',
      active: location.pathname === '/',
      icon: (
        <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M4 11.5 12 4l8 7.5M6.5 10v9h11v-9" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ),
    },
    {
      to: '/match/demo',
      label: 'Match',
      active: location.pathname.startsWith('/match'),
      icon: (
        <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="8" />
          <path d="M9.5 6.5c1.8 3 1.8 8 0 11M14.5 6.5c-1.8 3-1.8 8 0 11" strokeLinecap="round" />
        </svg>
      ),
    },
    {
      to: '/leaderboard',
      label: 'Leaderboard',
      active: location.pathname === '/leaderboard',
      icon: (
        <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M4 20h16M7 20v-7M12 20V6M17 20v-10" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ),
    },
    {
      to: '/profile',
      label: 'Profile',
      active: location.pathname === '/profile',
      icon: (
        <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="8" r="3.5" />
          <path d="M5 20c1.4-3.6 4-5 7-5s5.6 1.4 7 5" strokeLinecap="round" />
        </svg>
      ),
    },
  ];
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/95 px-2 pb-[max(0.25rem,env(safe-area-inset-bottom))] pt-1 backdrop-blur-sm lg:hidden"
      aria-label="Bottom navigation"
    >
      <div className="mx-auto flex max-w-md items-stretch gap-1">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            aria-current={item.active ? 'page' : undefined}
            className={`nav-link ${item.active ? 'bg-accent/10 text-accent' : 'text-muted hover:text-fg'}`}
          >
            {item.icon}
            <span className="truncate">{item.label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

export function PageShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-[100dvh] bg-bg">
      <TopBar />
      <main className={`mx-auto w-full ${wide ? 'max-w-6xl' : 'max-w-2xl'} px-3.5 pb-24 pt-3.5 sm:px-4 lg:pb-10 lg:pt-5`}>
        {children}
      </main>
      <BottomNav />
    </div>
  );
}

export function TeamBadge({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' }) {
  const cls = size === 'sm' ? 'h-6 w-6 text-[9px]' : 'h-9 w-9 text-[11px]';
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full border font-extrabold tracking-tight ${teamBadgeTone(name)} ${cls}`}
      aria-hidden="true"
    >
      {teamShort(name)}
    </span>
  );
}

export function Avatar({ name, size = 'md', highlight = false }: { name: string; size?: 'sm' | 'md' | 'lg'; highlight?: boolean }) {
  const cls = size === 'sm' ? 'h-7 w-7 text-[11px]' : size === 'lg' ? 'h-16 w-16 text-xl' : 'h-9 w-9 text-xs';
  const tone = highlight
    ? 'border-accent/40 bg-accent/15 text-accent'
    : 'border-line bg-elevated text-fg';
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full border font-bold ${tone} ${cls}`}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

export function BallChip({
  ball,
  size = 'md',
  animate = false,
}: {
  ball: Pick<Ball, 'wicket' | 'extra_type' | 'runs_bat'>;
  size?: 'sm' | 'md';
  animate?: boolean;
}) {
  const chip = chipFor(ball);
  return (
    <span
      className={`${CHIP_CLASS[chip.tone]} ${size === 'sm' ? '!h-6 !min-w-[24px] !text-[10px]' : ''} ${animate ? 'animate-chip-in' : ''}`}
      title={chip.label}
      aria-label={chip.label}
    >
      {chip.text}
    </span>
  );
}

export function AiSparkle({ label = 'AI' }: { label?: string }) {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border border-ai/35 bg-aibg px-2 py-0.5 text-[10px] font-semibold text-aitext"
      title="AI-generated commentary (grounded on ball data)"
    >
      <svg viewBox="0 0 24 24" className="h-2.5 w-2.5" fill="currentColor" aria-hidden="true">
        <path d="M12 2l1.8 5.7L19.5 9l-5.7 1.8L12 16.5l-1.8-5.7L4.5 9l5.7-1.3L12 2zm6.5 12l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9.9-2.6z" />
      </svg>
      {label}
    </span>
  );
}

export function LiveBadge({ status }: { status: string }) {
  return (
    <span className={`badge ${statusClass(status)}`} role="status" aria-live="polite">
      <span
        className={`h-1.5 w-1.5 rounded-full ${status === 'live' ? 'animate-pulse bg-accent' : 'bg-warn'}`}
        aria-hidden="true"
      />
      {statusText(status)}
    </span>
  );
}

export function MachineBadge({ status }: { status: string }) {
  if (status === 'live') return null;
  return (
    <span className={`badge ${statusClass(status)}`} role="status" aria-live="polite">
      {statusText(status)}
    </span>
  );
}

/** Compact sticky score strip that remains visible across all match tabs. */
export function ScoreStrip({ snapshot, status = 'live' }: { snapshot: Snapshot; status?: string }) {
  const s = snapshot.score;
  const isSecond = snapshot.innings === 2 && snapshot.target !== null;
  return (
    <section className="card overflow-hidden" aria-label="Live score">
      <div className="flex items-center justify-between gap-2 border-b border-line px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted">
          <TeamBadge name={snapshot.batting_team_name} size="sm" />
          <span className="truncate font-semibold text-fg">{snapshot.batting_team_name}</span>
          <span className="shrink-0 rounded-md border border-line bg-card2 px-1.5 py-0.5 text-[10px] font-medium text-muted">
            Inn {snapshot.innings}
          </span>
          {snapshot.free_hit && (
            <span className="shrink-0 rounded-md border border-warn/35 bg-warnbg px-1.5 py-0.5 text-[10px] font-semibold text-warn">
              Free hit
            </span>
          )}
        </div>
        <LiveBadge status={status} />
      </div>

      <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 sm:px-4 sm:py-3">
        <div className="min-w-0" aria-live="polite" aria-atomic="true">
          <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="score-display text-[32px] sm:text-4xl">
              {s.runs}/{s.wickets}
            </span>
            <span className="text-sm font-medium text-muted tnum">({s.overs} ov)</span>
          </p>
          <p className="mt-0.5 truncate text-[11px] text-muted sm:text-xs">
            vs {snapshot.bowling_team_name} · Cycle {snapshot.cycle}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-3 text-right sm:gap-4">
          <div>
            <p className="text-[10px] font-medium uppercase tracking-wide text-muted">CRR</p>
            <p className="text-sm font-bold text-fg tnum sm:text-base">{s.run_rate.toFixed(2)}</p>
          </div>
          {isSecond && snapshot.required_rate !== null && (
            <div className="border-l border-line pl-3 sm:pl-4">
              <p className="text-[10px] font-medium uppercase tracking-wide text-muted">RRR</p>
              <p className="text-sm font-bold text-accent tnum sm:text-base">{snapshot.required_rate.toFixed(2)}</p>
            </div>
          )}
          {isSecond && snapshot.required_rate === null && (
            <div className="border-l border-line pl-3 sm:pl-4">
              <p className="text-[10px] font-medium uppercase tracking-wide text-muted">Target</p>
              <p className="text-sm font-bold text-fg tnum sm:text-base">{snapshot.target}</p>
            </div>
          )}
        </div>
      </div>

      {isSecond && snapshot.runs_needed !== null && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 border-t border-line bg-card2 px-3.5 py-1.5 text-[11px] sm:px-4 sm:text-xs">
          <span>
            <span className="text-muted">Need </span>
            <span className="font-semibold text-fg tnum">{snapshot.runs_needed}</span>
            <span className="text-muted"> off </span>
            <span className="font-semibold text-fg tnum">{snapshot.balls_remaining}</span>
            <span className="text-muted"> balls</span>
          </span>
          <span className="text-muted tnum">
            Target <span className="font-semibold text-fg">{snapshot.target}</span>
          </span>
        </div>
      )}
    </section>
  );
}

export function BallFeedItem({ ball, emphasizeKeyMoments = true }: { ball: Ball; emphasizeKeyMoments?: boolean }) {
  const isBoundary = ball.runs_bat === 4 || ball.runs_bat === 6;
  const isWicket = ball.wicket;
  const highlightCls = emphasizeKeyMoments
    ? isWicket
      ? 'border-l-2 border-l-wicket bg-wicketbg/25'
      : ball.runs_bat === 6
        ? 'border-l-2 border-l-ai bg-aibg/35'
        : ball.runs_bat === 4
          ? 'border-l-2 border-l-accent bg-accent/[0.06]'
          : 'border-l-2 border-l-transparent'
    : '';
  const ballLabel = `${ball.over - 1}.${ball.ball === 0 ? 0 : ball.ball}`;
  return (
    <li className={`flex gap-3 border-b border-line/60 px-3 py-3 transition-colors last:border-b-0 ${highlightCls}`}>
      <div className="flex w-10 shrink-0 flex-col items-center gap-1 pt-0.5">
        <BallChip ball={ball} />
        <span className="text-[10px] font-medium text-muted tnum">{ballLabel}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-snug">
          <span className="font-semibold text-fg">{ball.batter}</span>
          <span className="text-[11px] text-muted">b {ball.bowler.split(' ').slice(-1)[0]}</span>
          {isWicket && (
            <span className="rounded-md border border-wicket/40 bg-wicketbg px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#FFB4B6]">
              Wicket{ball.wicket_type ? ` · ${ball.wicket_type}` : ''}
            </span>
          )}
          {!isWicket && isBoundary && (
            <span
              className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                ball.runs_bat === 6 ? 'bg-ai/20 text-aitext' : 'bg-accent/15 text-accent'
              }`}
            >
              {ball.runs_bat === 6 ? 'Six' : 'Four'}
            </span>
          )}
          {ball.extra_type === 'wide' && (
            <span className="rounded-md bg-warnbg px-1.5 py-0.5 text-[10px] font-semibold text-warn">Wide</span>
          )}
          {ball.extra_type === 'no_ball' && (
            <span className="rounded-md bg-warnbg px-1.5 py-0.5 text-[10px] font-semibold text-warn">
              {ball.free_hit ? 'Free hit · NB' : 'No ball'}
            </span>
          )}
          {ball.commentary_status === 'ai' && <AiSparkle />}
        </div>
        <p className="mt-1 text-[13px] leading-relaxed text-muted sm:text-sm">
          {ball.commentary || `${ball.runs} run${ball.runs === 1 ? '' : 's'}.`}
        </p>
      </div>
      <div className="hidden shrink-0 self-start pt-0.5 text-right text-[11px] text-muted tnum sm:block">
        {ball.score.runs}/{ball.score.wickets}
      </div>
    </li>
  );
}

export function SummaryCard({ summary }: { summary: InningsSummary }) {
  const isAi = summary.phrased_by === 'ai';
  return (
    <div className={`rounded-2xl border p-4 ${isAi ? 'border-ai/30 bg-aibg/55' : 'border-line bg-card2/60'}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-fg">
            Innings {summary.innings} summary
            {summary.batting_team_name ? ` · ${summary.batting_team_name}` : ''}
          </h3>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {isAi ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-ai/35 bg-aibg px-2 py-0.5 text-[10px] font-semibold text-aitext">
              AI-phrased
            </span>
          ) : (
            <span className="rounded-full border border-line px-2 py-0.5 text-[10px] font-medium text-muted">
              {summary.phrased_by === 'fallback' ? 'Key facts · AI fallback' : 'Key facts'}
            </span>
          )}
          <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">Cycle {summary.cycle}</span>
        </div>
      </div>
      {summary.runs !== undefined && summary.runs !== null && (
        <p className="mt-1.5 text-xs font-medium text-muted tnum">
          Final: {summary.runs}/{summary.wickets} in {summary.overs} overs
        </p>
      )}
      <ul className="mt-2.5 space-y-1.5 text-sm text-fg/90">
        {summary.highlights.map((h, idx) => (
          <li key={idx} className="flex gap-2">
            <span className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${isAi ? 'bg-ai' : 'bg-accent'}`} aria-hidden="true" />
            <span>{h.text}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[10px] text-muted">
        {isAi ? 'Rewritten by the AI model from verified match facts.' : 'Computed from verified match facts (no AI phrasing).'}
      </p>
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
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-44 w-full" />
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="card border-wicket/25 p-6 text-center" role="alert">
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
    <div className="rounded-2xl border border-dashed border-line bg-card2/60 p-6 text-center">
      <p className="text-sm font-medium text-fg">{title}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

export function LoginGate({ message }: { message: string }) {
  const location = useLocation();
  const next = encodeURIComponent(`${location.pathname}${location.search}`);
  return (
    <div className="rounded-xl border border-line bg-card2 p-4 text-center">
      <p className="text-sm text-muted">{message}</p>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <Link to={`/login?next=${next}`} className="btn-primary !px-4 text-xs sm:text-sm">
          Log in
        </Link>
        <Link to={`/signup?next=${next}`} className="btn-ghost !px-4 text-xs sm:text-sm">
          Create account
        </Link>
      </div>
    </div>
  );
}

function rankBadgeStyle(rank: number): string {
  if (rank === 1) return 'border-warn/50 bg-warnbg text-warn';
  if (rank === 2) return 'border-[#94A3B8]/40 bg-[#1B262B] text-[#CBD5E1]';
  if (rank === 3) return 'border-[#C27848]/45 bg-[#2A1D14] text-[#E6A77A]';
  return 'border-transparent bg-transparent text-muted';
}

export function LeaderboardList({ entries, currentUserId }: { entries: LeaderEntry[]; currentUserId?: string }) {
  if (entries.length === 0) {
    return <EmptyState title="No points yet." hint="Predict the next over to appear on the board." />;
  }
  return (
    <ol className="space-y-1.5">
      {entries.map((entry) => {
        const isYou = Boolean(currentUserId && entry.user_id === currentUserId);
        const isTop3 = entry.rank <= 3;
        return (
          <li
            key={entry.user_id}
            className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors ${
              isYou
                ? 'border-accent/45 bg-accent/10'
                : isTop3
                  ? 'border-line bg-card2'
                  : 'border-transparent hover:border-line/70 hover:bg-card2/60'
            }`}
          >
            <span
              className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-extrabold tnum ${rankBadgeStyle(entry.rank)}`}
              aria-label={`Rank ${entry.rank}`}
            >
              {entry.rank}
            </span>
            <Avatar name={entry.name} size="sm" highlight={isYou} />
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-fg">
              {entry.name}
              {isYou && (
                <span className="ml-2 inline-flex rounded-md bg-accent px-1.5 py-0.5 text-[10px] font-bold text-[#05160E]">
                  You
                </span>
              )}
            </span>
            <span className="shrink-0 text-right">
              <span className="text-sm font-extrabold text-fg tnum">{entry.points}</span>
              <span className="ml-1 text-[10px] text-muted">pts</span>
            </span>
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
  subtitle,
  children,
  flush = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  flush?: boolean;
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
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="presentation">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-[1px]" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-line bg-card shadow-2xl animate-fade-up sm:max-h-[82dvh] sm:rounded-3xl"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold text-fg">{title}</h2>
            {subtitle && <p className="truncate text-[11px] text-muted">{subtitle}</p>}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-line bg-card2 text-muted transition-colors hover:border-line2 hover:text-fg"
            aria-label="Close"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className={flush ? 'flex min-h-0 flex-1 flex-col' : 'min-h-0 flex-1 overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))]'}>
          {children}
        </div>
      </div>
    </div>
  );
}

export function TimeStamp({ iso }: { iso: string }) {
  return <span className="text-[11px] text-muted tnum">{formatTime(iso)}</span>;
}
