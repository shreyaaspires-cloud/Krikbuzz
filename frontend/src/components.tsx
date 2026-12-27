import { useEffect, useRef, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from './auth';
import type { Ball, InningsSummary, LeaderEntry, Snapshot } from './types';
import {
  CHIP_CLASS,
  chipFor,
  formatTime,
  formatUpdatedTime,
  initials,
  statusText,
  teamBadgeTone,
  teamShort,
} from './utils';

/** Red cricket ball mark + italic deep-pine serif Krikbuzz wordmark matching approved-mobile.png. */
export function Logo({ small = false }: { small?: boolean }) {
  return (
    <Link to="/" className="flex shrink-0 items-center gap-2 rounded-lg" aria-label="Krikbuzz Live home">
      <svg viewBox="0 0 24 24" className={small ? 'h-5 w-5' : 'h-6 w-6'} aria-hidden="true">
        <circle cx="12" cy="12" r="10.5" fill="#C8322B" />
        <path
          d="M7.5 4.2c3.5 3.6 3.5 12 0 15.6M16.5 4.2c-3.5 3.6-3.5 12 0 15.6"
          fill="none"
          stroke="#FCFBF8"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <path
          d="M12 1.8v20.4"
          fill="none"
          stroke="#FCFBF8"
          strokeWidth="0.9"
          strokeDasharray="1.6 1.8"
          strokeOpacity="0.8"
        />
      </svg>
      <span
        className={`font-serif italic font-bold tracking-[-0.02em] text-accent ${
          small ? 'text-[20px] leading-none' : 'text-[24px] leading-none'
        }`}
      >
        Krikbuzz
      </span>
    </Link>
  );
}

/** Compact warm off-white top bar (masthead on Home, clean nav on desktop). */
export function TopBar({ minimal = false }: { minimal?: boolean }) {
  const { user } = useAuth();
  const location = useLocation();
  const navItems = [
    { to: '/', label: 'Home', active: location.pathname === '/' },
    { to: '/match/demo', label: 'Match', active: location.pathname.startsWith('/match') },
    { to: '/leaderboard', label: 'Leaderboard', active: location.pathname === '/leaderboard' },
    { to: '/profile', label: 'Profile', active: location.pathname === '/profile' },
  ];
  return (
    <header className="sticky top-0 z-30 border-b border-line/80 bg-bg/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 w-full max-w-[1200px] items-center justify-between gap-3 px-4 sm:px-5">
        <Logo />
        {!minimal && (
          <nav className="hidden items-center gap-1 lg:flex" aria-label="Main navigation">
            {navItems.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                aria-current={item.active ? 'page' : undefined}
                className={`inline-flex min-h-[40px] items-center rounded-full px-4 text-sm font-medium transition-colors ${
                  item.active
                    ? 'bg-sage text-accent'
                    : 'text-muted hover:bg-card2 hover:text-fg'
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        )}
        {user ? (
          <Link
            to="/profile"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-sage2 bg-sage text-xs font-semibold text-accent transition-colors hover:bg-sage2"
            aria-label={`Profile for ${user.name}`}
            title={user.name}
          >
            {initials(user.name)}
          </Link>
        ) : (
          <Link
            to="/login"
            className="inline-flex min-h-[40px] shrink-0 items-center rounded-full border border-sage2 bg-sage px-3.5 text-xs font-semibold text-accent transition-colors hover:bg-sage2"
          >
            Log in
          </Link>
        )}
      </div>
    </header>
  );
}

/** 4-icon aligned bottom navigation matching approved-mobile.png. */
export function BottomNav() {
  const location = useLocation();
  const currentMatch = location.pathname.match(/^\/match\/([^/]+)/)?.[1] || 'demo';
  const items = [
    {
      to: '/',
      label: 'Home',
      active: location.pathname === '/',
      icon: (active: boolean) => (
        <svg viewBox="0 0 24 24" className="h-[22px] w-[22px]" aria-hidden="true">
          <path
            d="M4 11.2 12 4.5l8 6.7V19a1.5 1.5 0 0 1-1.5 1.5h-4v-5.5h-5V20.5h-4A1.5 1.5 0 0 1 4 19v-7.8Z"
            fill={active ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
        </svg>
      ),
    },
    {
      to: `/match/${currentMatch}`,
      label: 'Match',
      active: location.pathname.startsWith('/match'),
      icon: (active: boolean) => (
        <svg viewBox="0 0 24 24" className="h-[22px] w-[22px]" aria-hidden="true">
          <circle
            cx="12"
            cy="12"
            r="8.5"
            fill={active ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <path
            d="M8.6 5.8c2.4 3.2 2.4 9.2 0 12.4M15.4 5.8c-2.4 3.2-2.4 9.2 0 12.4"
            fill="none"
            stroke={active ? '#FCFBF8' : 'currentColor'}
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      ),
    },
    {
      to: '/leaderboard',
      label: 'Leaderboard',
      active: location.pathname === '/leaderboard',
      icon: (active: boolean) => (
        <svg viewBox="0 0 24 24" className="h-[22px] w-[22px]" fill="none" stroke="currentColor" aria-hidden="true">
          <path
            d="M6.5 19v-5.5M12 19V5.5M17.5 19v-8.5"
            strokeWidth={active ? '2.4' : '1.8'}
            strokeLinecap="round"
          />
        </svg>
      ),
    },
    {
      to: '/profile',
      label: 'Profile',
      active: location.pathname === '/profile',
      icon: (active: boolean) => (
        <svg viewBox="0 0 24 24" className="h-[22px] w-[22px]" aria-hidden="true">
          <circle
            cx="12"
            cy="8"
            r="3.4"
            fill={active ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <path
            d="M5.5 19.5c1.3-3.4 3.6-4.8 6.5-4.8s5.2 1.4 6.5 4.8"
            fill={active ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
      ),
    },
  ];
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/95 px-2 pb-[max(0.3rem,env(safe-area-inset-bottom))] pt-1 backdrop-blur-sm lg:hidden"
      aria-label="Bottom navigation"
    >
      <div className="mx-auto flex max-w-md items-stretch">
        {items.map((item) => (
          <NavLink
            key={item.label}
            to={item.to}
            aria-current={item.active ? 'page' : undefined}
            className={`nav-link ${item.active ? 'text-accent' : 'text-muted hover:text-fg'}`}
          >
            {item.icon(item.active)}
            <span className="truncate">{item.label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

export function PageShell({
  children,
  wide = false,
  hideTopBar = false,
}: {
  children: ReactNode;
  wide?: boolean;
  hideTopBar?: boolean;
}) {
  return (
    <div className="min-h-[100dvh] bg-bg">
      {!hideTopBar && <TopBar />}
      <main
        className={`mx-auto w-full ${
          wide ? 'max-w-[1200px]' : 'max-w-2xl'
        } px-4 pb-24 pt-3 sm:px-5 lg:pb-12 lg:pt-5`}
      >
        {children}
      </main>
      <BottomNav />
    </div>
  );
}

/** Compact shield/crest team mark matching approved-mobile.png. */
export function TeamShield({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  const tone = teamBadgeTone(name);
  const code = teamShort(name);
  const cls =
    size === 'sm'
      ? 'h-6 w-6 text-[9px]'
      : size === 'lg'
        ? 'h-12 w-12 text-sm'
        : 'h-9 w-9 text-[11px]';
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-xl border font-bold tracking-tight ${tone} ${cls}`}
      aria-hidden="true"
    >
      {code}
    </span>
  );
}

export function TeamBadge({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' }) {
  return <TeamShield name={name} size={size} />;
}

export function Avatar({
  name,
  size = 'md',
  highlight = false,
}: {
  name: string;
  size?: 'sm' | 'md' | 'lg';
  highlight?: boolean;
}) {
  const cls =
    size === 'sm'
      ? 'h-8 w-8 text-[11px]'
      : size === 'lg'
        ? 'h-16 w-16 text-xl'
        : 'h-10 w-10 text-xs';
  const tone = highlight
    ? 'border-accent/40 bg-sage2 text-accent'
    : 'border-sage2 bg-sage text-accent';
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full border font-semibold ${tone} ${cls}`}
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
      className={`${CHIP_CLASS[chip.tone]} ${
        size === 'sm' ? '!h-7 !min-w-[28px] !text-[12px]' : ''
      } ${animate ? 'animate-chip-in' : ''}`}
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
      className="inline-flex items-center gap-1 rounded-full border border-sage2 bg-sage px-2 py-0.5 text-[10px] font-semibold text-accent"
      title="AI-generated commentary"
    >
      {label}
    </span>
  );
}

/** Single unified status label — never duplicate offline/reconnecting pills! */
export function ConnectionLabel({
  status,
  lastUpdatedAt,
}: {
  status: string;
  lastUpdatedAt?: number | null;
}) {
  if (status === 'live') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.06em] text-fg" role="status" aria-live="polite">
        <span className="h-2 w-2 rounded-full bg-live" aria-hidden="true" />
        LIVE
      </span>
    );
  }
  const timeStr = formatUpdatedTime(lastUpdatedAt);
  const label =
    status === 'offline'
      ? timeStr
        ? `Offline · Last updated ${timeStr}`
        : 'Offline'
      : statusText(status);
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-warn/25 bg-warnbg px-2.5 py-0.5 text-[11px] font-semibold text-warn" role="status" aria-live="polite">
      <span className="h-1.5 w-1.5 rounded-full bg-warn" aria-hidden="true" />
      {label}
    </span>
  );
}

export function LiveBadge({ status }: { status: string }) {
  return <ConnectionLabel status={status} />;
}

export function MachineBadge({ status }: { status: string }) {
  if (status === 'live') return null;
  return <ConnectionLabel status={status} />;
}

/** Clean editorial live score header matching approved-mobile.png middle panel. */
export function ScoreStrip({ snapshot, status }: { snapshot: Snapshot; status?: string }) {
  const s = snapshot.score;
  const isSecond = snapshot.innings === 2 && snapshot.target !== null;
  const battingName = snapshot.batting_team_name;
  const oppName = snapshot.bowling_team_name;

  return (
    <section className="pb-1 pt-2" aria-label="Live score">
      <div className="flex items-center gap-3">
        <TeamShield name={battingName} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[17px] font-bold leading-tight text-fg">{battingName}</p>
          <p className="truncate text-sm text-muted">vs {oppName}</p>
        </div>
        {status && status !== 'live' && <ConnectionLabel status={status} />}
      </div>

      <div className="mt-4 flex items-center gap-4" aria-live="polite" aria-atomic="true">
        <span className="score-display text-[48px] text-accent sm:text-[56px]">
          {s.runs}/{s.wickets}
        </span>
        <span className="h-10 w-px bg-line2" aria-hidden="true" />
        <span className="text-[16px] font-medium text-muted tnum sm:text-lg">
          {s.overs} overs
        </span>
      </div>

      <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-muted tnum">
        <span>{snapshot.innings === 1 ? '1st innings' : '2nd innings'}</span>
        <span aria-hidden="true">·</span>
        <span>CRR {s.run_rate.toFixed(2)}</span>
        {isSecond && snapshot.required_rate !== null && (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-accent">RRR {snapshot.required_rate.toFixed(2)}</span>
          </>
        )}
        {isSecond && snapshot.runs_needed !== null && (
          <>
            <span aria-hidden="true">·</span>
            <span>
              Need {snapshot.runs_needed} off {snapshot.balls_remaining}
            </span>
          </>
        )}
        {snapshot.free_hit && (
          <span className="ml-1 rounded-full bg-warnbg px-2 py-0.5 text-[11px] font-semibold text-warn">
            Free hit
          </span>
        )}
      </p>
    </section>
  );
}

export function BallFeedItem({ ball }: { ball: Ball }) {
  const isWicket = ball.wicket;
  const ballLabel = `${ball.over - 1}.${ball.ball === 0 ? 0 : ball.ball}`;
  return (
    <li
      className={`flex items-start gap-3 border-b border-line py-3 last:border-b-0 ${
        isWicket ? 'bg-wicketbg/40 px-2 -mx-2 rounded-lg' : ''
      }`}
    >
      <span className="w-10 shrink-0 pt-0.5 text-[13px] font-medium text-muted tnum">
        {ballLabel}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[14px] leading-snug text-fg">
          {ball.commentary || `${ball.batter} scores ${ball.runs}.`}
        </p>
        {(isWicket || ball.runs_bat === 4 || ball.runs_bat === 6 || ball.commentary_status === 'ai' || ball.extra_type) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <BallChip ball={ball} size="sm" />
            {isWicket && (
              <span className="text-[11px] font-semibold text-wicket">
                Wicket{ball.wicket_type ? ` · ${ball.wicket_type}` : ''}
              </span>
            )}
            {ball.extra_type === 'wide' && (
              <span className="text-[11px] font-medium text-warn">Wide</span>
            )}
            {ball.extra_type === 'no_ball' && (
              <span className="text-[11px] font-medium text-warn">
                {ball.free_hit ? 'Free hit · NB' : 'No ball'}
              </span>
            )}
            {ball.commentary_status === 'ai' && <AiSparkle />}
          </div>
        )}
      </div>
      <span className="hidden shrink-0 pt-0.5 text-xs text-muted tnum sm:block">
        {ball.score.runs}/{ball.score.wickets}
      </span>
    </li>
  );
}

export function SummaryCard({ summary }: { summary: InningsSummary }) {
  return (
    <div className="rounded-2xl border border-sage2 bg-sage/60 p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-accent">
          Innings {summary.innings} summary
          {summary.batting_team_name ? ` · ${summary.batting_team_name}` : ''}
        </h3>
        <span className="text-[11px] font-medium text-muted">Match {summary.cycle}</span>
      </div>
      {summary.runs !== undefined && summary.runs !== null && (
        <p className="mt-1 text-xs text-muted tnum">
          Final: {summary.runs}/{summary.wickets} ({summary.overs} ov)
        </p>
      )}
      <ul className="mt-2 space-y-1 text-sm text-fg">
        {summary.highlights.map((h, idx) => (
          <li key={idx} className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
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
    <div className="space-y-4 pt-2" aria-label="Loading match" role="status">
      <div className="flex items-center gap-3">
        <Skeleton className="h-12 w-12 rounded-xl" />
        <div className="space-y-2 flex-1">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-28" />
        </div>
      </div>
      <Skeleton className="h-14 w-56" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-20 w-full" />
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="card border-line p-6 text-center" role="alert">
      <p className="text-sm text-fg">{message}</p>
      {onRetry && (
        <button type="button" className="btn-primary mt-4" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-line2 bg-card2/50 p-6 text-center">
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

export function LeaderboardList({
  entries,
  currentUserId,
  onSelectEntry,
}: {
  entries: (LeaderEntry & { is_demo?: boolean; initials?: string })[];
  currentUserId?: string;
  onSelectEntry?: (userId: string) => void;
}) {
  if (entries.length === 0) {
    return (
      <EmptyState
        title="No ranked predictions yet"
        hint="Predict the next over in a live match to appear on the board."
      />
    );
  }
  return (
    <ol className="divide-y divide-line">
      {entries.map((entry) => {
        const isYou = Boolean(currentUserId && entry.user_id === currentUserId);
        const content = (
          <>
            <span className={`w-7 shrink-0 text-sm font-semibold tnum ${entry.rank <= 3 ? 'text-accent' : 'text-muted'}`}>
              {entry.rank}
            </span>
            <Avatar name={entry.name} size="sm" highlight={isYou} />
            <span className="min-w-0 flex-1 truncate text-left text-sm font-medium text-fg">
              {entry.name}
              {isYou && (
                <span className="ml-2 inline-flex rounded-full bg-sage2 px-2 py-0.5 text-[10px] font-semibold text-accent">
                  You
                </span>
              )}
              {entry.is_demo && (
                <span className="ml-2 inline-flex rounded-full border border-line2 bg-card2 px-1.5 py-0.5 text-[10px] font-medium text-muted">
                  Demo
                </span>
              )}
            </span>
            <span className="shrink-0 text-right">
              <span className="text-sm font-bold text-fg tnum">{entry.points}</span>
              <span className="ml-1 text-xs text-muted">pts</span>
            </span>
          </>
        );
        return (
          <li key={entry.user_id} className={isYou ? 'bg-sage/60 -mx-2 px-2 rounded-xl' : ''}>
            {onSelectEntry ? (
              <button
                type="button"
                className="flex w-full min-h-[52px] items-center gap-3 py-2.5 text-left transition-colors hover:bg-card2/60"
                onClick={() => onSelectEntry(entry.user_id)}
              >
                {content}
              </button>
            ) : (
              <div className="flex min-h-[52px] items-center gap-3 py-2.5">{content}</div>
            )}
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
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="presentation">
      <div className="absolute inset-0 bg-[#1A1F1C]/40 backdrop-blur-[1px]" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-line bg-bg shadow-2xl animate-fade-up sm:max-h-[82dvh] sm:rounded-3xl"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold text-fg">{title}</h2>
            {subtitle && <p className="truncate text-xs text-muted">{subtitle}</p>}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-card text-muted transition-colors hover:bg-card2 hover:text-fg"
            aria-label="Close"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className={flush ? 'flex min-h-0 flex-1 flex-col' : 'min-h-0 flex-1 overflow-y-auto p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]'}>
          {children}
        </div>
      </div>
    </div>
  );
}

export function TimeStamp({ iso }: { iso: string }) {
  return <span className="text-[11px] text-muted tnum">{formatTime(iso)}</span>;
}
