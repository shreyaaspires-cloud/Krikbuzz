import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BottomNav, Skeleton, TeamBadge, TopBar } from '../components';
import { useHighlightsRail, useHomeLive, type HomeLive } from '../homeLive';
import type { Ball, HighlightItem } from '../types';
import { CHIP_CLASS, chipFor, formatTime, statusClass, statusText } from '../utils';

const HERO_ART = '/art/stadium-night.svg';
const CROPS = ['68% 45%', '40% 55%', '82% 50%', '55% 35%'];

function archiveDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' · ' + formatTime(iso);
}

function HeroArt({ position = '68% 45%' }: { position?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(120% 90% at 78% 10%, rgba(61,220,132,0.28), transparent 55%), linear-gradient(160deg, #0c2f24 0%, #07120f 60%, #0b2b21 100%)',
        }}
        aria-hidden="true"
      >
        <div className="absolute bottom-0 right-0 h-2/3 w-2/3 opacity-40" style={{ background: 'linear-gradient(115deg, transparent 42%, rgba(216,247,231,0.35) 43%, rgba(216,247,231,0.35) 45%, transparent 46%, transparent 54%, rgba(216,247,231,0.25) 55%, transparent 56%)' }} />
      </div>
    );
  }
  return (
    <img
      src={HERO_ART}
      alt=""
      aria-hidden="true"
      loading="eager"
      decoding="async"
      onError={() => setFailed(true)}
      className="absolute inset-0 h-full w-full object-cover"
      style={{ objectPosition: position }}
    />
  );
}

/* ------------------------------------------------------------------- hero */
function LiveHero({ live }: { live: HomeLive }) {
  const snap = live.snapshot;

  if (live.error && !snap) {
    return (
      <section className="relative flex min-h-[324px] flex-col items-center justify-center overflow-hidden rounded-[22px] border border-line bg-card p-6 text-center" aria-label="Live match unavailable">
        <HeroArt />
        <div className="absolute inset-0 bg-black/45" aria-hidden="true" />
        <div className="relative">
          <p className="text-sm font-semibold text-fg">Could not load the live match.</p>
          <p className="mt-1 text-xs text-muted">{live.error}</p>
          <button type="button" className="btn-primary mt-4" onClick={live.retry}>
            Try again
          </button>
        </div>
      </section>
    );
  }

  if (!snap) {
    return (
      <section className="relative min-h-[324px] overflow-hidden rounded-[22px] border border-line bg-card sm:min-h-[380px] lg:h-[400px]" aria-label="Loading live match" role="status">
        <div className="absolute inset-0 skeleton !rounded-none opacity-60" aria-hidden="true" />
        <div className="relative flex min-h-[324px] flex-col justify-between p-5 sm:min-h-[380px] sm:p-7 lg:h-full lg:min-h-0 lg:p-9">
          <Skeleton className="h-6 w-40" />
          <div className="space-y-3">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-11 w-44" />
            <Skeleton className="h-4 w-56" />
            <Skeleton className="h-11 w-44" />
          </div>
        </div>
      </section>
    );
  }

  const s = snap.score;
  const isChase = snap.innings === 2 && snap.target !== null;
  const inningsLine = isChase
    ? snap.runs_needed !== null && snap.balls_remaining !== null
      ? `Need ${snap.runs_needed} runs from ${snap.balls_remaining} balls${snap.required_rate !== null ? ` · Required rate ${snap.required_rate.toFixed(2)}` : ''}`
      : `Chasing ${snap.target}`
    : `Run rate ${s.run_rate.toFixed(2)} per over`;
  const isLive = live.status === 'live' && !live.stale;

  return (
    <section
      className="relative isolate min-h-[324px] overflow-hidden rounded-[22px] border border-line bg-card sm:min-h-[380px] lg:h-[400px]"
      aria-label="Featured live match"
    >
      <HeroArt />
      <div className="absolute inset-0 bg-gradient-to-r from-[#030d0a] via-[#030d0a]/80 to-[#030d0a]/15" aria-hidden="true" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#030d0a] via-transparent to-[#030d0a]/35" aria-hidden="true" />

      <div className="relative flex min-h-[324px] flex-col justify-between p-5 sm:min-h-[380px] sm:p-7 lg:h-full lg:min-h-0 lg:p-9">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${statusClass(live.status)}`} role="status" aria-live="polite">
            <span className={`h-1.5 w-1.5 rounded-full ${isLive ? 'animate-pulse bg-accent' : 'bg-warn'}`} aria-hidden="true" />
            {statusText(live.status)}
            {live.stale && live.status !== 'offline' ? ' · last score' : ''}
          </span>
          <span className="rounded-full border border-white/10 bg-black/30 px-2.5 py-1 text-[11px] font-medium text-fg/80 backdrop-blur-sm">
            Simulated T20
          </span>
          <span className="text-[11px] text-fg/60 tnum">Cycle {snap.cycle}</span>
        </div>

        <div className="max-w-[580px]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-fg/70 sm:text-xs">
            {snap.team_a} <span className="text-fg/45">vs</span> {snap.team_b}
          </p>
          <h1 className="mt-1.5 text-[26px] font-extrabold leading-[1.05] tracking-[-0.03em] text-fg sm:text-4xl lg:text-[42px]">
            {snap.batting_team_name} <span className="font-semibold text-fg/55">batting</span>
          </h1>

          <div className="mt-3 flex flex-wrap items-end gap-x-3 gap-y-1" aria-live="polite">
            <span className="score-display text-[46px] leading-none text-fg sm:text-[54px] lg:text-[60px]">
              {s.runs}/{s.wickets}
            </span>
            <span className="pb-1 text-sm font-medium text-fg/70 tnum sm:text-base">({s.overs} overs)</span>
          </div>
          <p className="mt-2 text-[13px] font-medium text-fg/85 tnum sm:text-sm">
            {inningsLine}
            <span className="text-fg/50"> · Innings {snap.innings}</span>
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-3 sm:mt-5">
            <Link to="/match/demo" className="btn-primary !px-5 shadow-accent">
              Open live match
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </Link>
            {!isLive && (
              <span className="text-[11px] text-warn">
                {live.status === 'offline' ? 'Offline · showing last saved score' : 'Reconnecting · showing last score'}
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/* --------------------------------------------------------- highlights rail */
function HighlightThumb({ item }: { item: HighlightItem }) {
  const crop = CROPS[item.cycle % CROPS.length];
  const [failed, setFailed] = useState(false);
  return (
    <div className="relative aspect-video overflow-hidden rounded-xl border border-line bg-card2">
      {!failed ? (
        <img
          src={HERO_ART}
          alt=""
          aria-hidden="true"
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
          style={{ objectPosition: crop }}
        />
      ) : (
        <div className="absolute inset-0 bg-[radial-gradient(120%_100%_at_70%_10%,rgba(61,220,132,0.25),transparent_60%),linear-gradient(150deg,#0c2f24,#07120f)]" aria-hidden="true" />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-[#030d0a] via-[#030d0a]/25 to-transparent" aria-hidden="true" />
      <span className="absolute left-2.5 top-2.5 rounded-md bg-black/55 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-fg/90 backdrop-blur-sm">
        Cycle {item.cycle}
      </span>
      <div className="absolute inset-x-2.5 bottom-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {item.team_codes.map((code, idx) => (
            <TeamBadge key={`${code}-${idx}`} name={code} size="sm" />
          ))}
          <span className="text-[11px] font-semibold text-fg/90 tnum">
            {item.innings.map((i) => `${i.runs}/${i.wickets}`).join(' · ')}
          </span>
        </div>
        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-fg/10 text-fg" aria-hidden="true">
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.4">
            <path d="M9 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </div>
    </div>
  );
}

function HighlightCard({ item, matchId }: { item: HighlightItem; matchId: string }) {
  return (
    <Link
      to={`/match/${matchId}/highlights/${item.cycle}`}
      className="group block w-[222px] shrink-0 snap-start rounded-2xl focus-visible:outline-offset-4 sm:w-[258px] lg:w-[264px]"
      aria-label={`Open recap: ${item.headline}, cycle ${item.cycle}`}
    >
      <HighlightThumb item={item} />
      <p className="mt-2 line-clamp-2 text-[13px] font-semibold leading-snug text-fg sm:text-sm">{item.headline}</p>
      <p className="mt-1 truncate text-[11px] text-muted">
        {item.teams[0]} vs {item.teams[1]}
      </p>
      <p className="mt-0.5 truncate text-[11px] text-muted/80 tnum">
        {archiveDate(item.completed_at) || `Cycle ${item.cycle}`} · Match {item.cycle}
      </p>
    </Link>
  );
}

function MomentCard({ ball }: { ball: Ball }) {
  const chip = chipFor(ball);
  const label = ball.wicket ? 'Wicket' : ball.runs_bat === 6 ? 'Six' : 'Four';
  return (
    <article className="w-[222px] shrink-0 snap-start rounded-2xl sm:w-[258px] lg:w-[264px]">
      <div className="relative flex aspect-video flex-col justify-between overflow-hidden rounded-xl border border-line bg-card2 p-3">
        <img
          src={HERO_ART}
          alt=""
          aria-hidden="true"
          loading="lazy"
          className="absolute inset-0 h-full w-full object-cover opacity-70"
          style={{ objectPosition: CROPS[ball.seq % CROPS.length] }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#030d0a] via-[#030d0a]/45 to-[#030d0a]/20" aria-hidden="true" />
        <div className="relative flex items-center justify-between">
          <span className="rounded-md bg-black/55 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-fg/90 backdrop-blur-sm">
            Over {ball.label}
          </span>
          <span className={CHIP_CLASS[chip.tone]} aria-hidden="true">
            {chip.text}
          </span>
        </div>
        <div className="relative">
          <p className="text-sm font-bold text-fg">
            {label} · {ball.batter}
          </p>
          <p className="mt-0.5 text-[11px] text-fg/70">vs {ball.bowler}</p>
        </div>
      </div>
      <p className="mt-2 line-clamp-2 text-[13px] font-semibold leading-snug text-fg sm:text-sm">{ball.commentary || chip.label}</p>
      <p className="mt-1 text-[11px] text-muted">Live match · Cycle {ball.cycle} · Innings {ball.innings}</p>
    </article>
  );
}

function RecentRail({ live }: { live: HomeLive }) {
  const snap = live.snapshot;
  const rail = useHighlightsRail('demo', snap?.cycle, live.status);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  const moments = useMemo(() => {
    if (!snap || rail.items.length > 0) return [];
    const key = (b: Ball) => b.wicket || b.runs_bat === 4 || b.runs_bat === 6;
    return live.balls
      .filter((b) => b.cycle === snap.cycle && b.innings === snap.innings && key(b))
      .slice(-6)
      .reverse();
  }, [live.balls, rail.items.length, snap]);

  const updateEdges = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);

  useEffect(() => {
    updateEdges();
    const el = scrollerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(updateEdges);
    observer.observe(el);
    window.addEventListener('resize', updateEdges);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateEdges);
    };
  }, [updateEdges, rail.items.length, moments.length]);

  function scrollByCards(dir: 1 | -1) {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(240, el.clientWidth * 0.7), behavior: 'smooth' });
  }

  if (rail.loading && rail.items.length === 0) {
    return (
      <section className="mt-5 sm:mt-7" aria-label="Loading recent highlights" role="status">
        <Skeleton className="h-6 w-40" />
        <div className="mt-3 flex gap-3 overflow-hidden">
          {[0, 1, 2].map((i) => (
            <div key={i} className="w-[222px] shrink-0 space-y-2 sm:w-[258px]">
              <Skeleton className="aspect-video w-full" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (rail.items.length === 0 && moments.length === 0) return null;

  const isArchive = rail.items.length > 0;
  const total = isArchive ? rail.items.length : moments.length;

  return (
    <section className="mt-5 sm:mt-7" aria-labelledby="recent-highlights-heading">
      <div className="mb-2.5 flex items-end justify-between gap-3">
        <div>
          <h2 id="recent-highlights-heading" className="text-[17px] font-bold tracking-tight text-fg sm:text-xl">
            {isArchive ? 'Recent highlights' : 'Moments so far'}
          </h2>
          <p className="mt-0.5 text-[11px] text-muted sm:text-xs">
            {isArchive
              ? `Completed matches from the live archive · ${total}${rail.nextCursor ? '+' : ''}`
              : 'Latest boundaries and wickets from the live match'}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {rail.error && (
            <button type="button" className="text-xs font-semibold text-accent hover:underline" onClick={rail.retry}>
              Retry
            </button>
          )}
          {isArchive && rail.nextCursor !== null && (
            <button
              type="button"
              className="!min-h-[36px] rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:border-line2"
              onClick={() => void rail.loadMore()}
            >
              View all
            </button>
          )}
          {isArchive && (
            <div className="hidden items-center gap-1.5 lg:flex">
              <button
                type="button"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-card text-fg transition-colors hover:border-line2 disabled:opacity-35"
                onClick={() => scrollByCards(-1)}
                disabled={!edges.left}
                aria-label="Scroll highlights left"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                  <path d="M15 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <button
                type="button"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-card text-fg transition-colors hover:border-line2 disabled:opacity-35"
                onClick={() => scrollByCards(1)}
                disabled={!edges.right}
                aria-label="Scroll highlights right"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                  <path d="M9 5l7 7-7 7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>
          )}
        </div>
      </div>

      {rail.error && isArchive && (
        <p className="mb-2 text-xs text-[#FFB4B6]" role="alert">
          {rail.error}
        </p>
      )}

      <div
        ref={scrollerRef}
        onScroll={updateEdges}
        className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-4 px-4 pb-1 sm:mx-0 sm:scroll-px-0 sm:px-0"
        aria-label={isArchive ? 'Recent match highlights' : 'Moments from the live match'}
      >
        {isArchive
          ? rail.items.map((item) => <HighlightCard key={item.cycle} item={item} matchId="demo" />)
          : moments.map((ball) => <MomentCard key={ball.seq} ball={ball} />)}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------- page */
export default function HomePage() {
  // One shared live subscription (single WebSocket) for both hero and rail.
  const live = useHomeLive('demo');
  return (
    <div className="min-h-[100dvh] bg-bg">
      <TopBar />
      <main className="mx-auto w-full max-w-[1200px] px-4 pb-28 pt-3 sm:pt-4 lg:pb-12 lg:pt-6">
        <LiveHero live={live} />
        <RecentRail live={live} />
        <footer className="mt-7 border-t border-line/60 pt-4 text-[11px] leading-relaxed text-muted">
          <p className="max-w-3xl">
            Simulated T20 with fictional teams. Free points only — no wagering, entry fees or cash prizes. Live scores
            stream over a native WebSocket; completed match recaps come from stored match history.
          </p>
        </footer>
      </main>
      <BottomNav />
    </div>
  );
}

