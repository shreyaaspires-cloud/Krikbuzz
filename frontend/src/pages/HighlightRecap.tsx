import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError, apiClient } from '../api';
import { ErrorState, PageShell, Skeleton, TeamBadge } from '../components';
import type { HighlightRecap } from '../types';
import { formatTime } from '../utils';

function InningsTotals({ recap }: { recap: HighlightRecap }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {recap.innings.map((inn) => (
        <div key={inn.innings} className="card p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <TeamBadge name={inn.batting_team} size="sm" />
              <span className="truncate text-sm font-semibold text-fg">{inn.batting_team_name}</span>
            </div>
            <span className="text-[11px] text-muted">Innings {inn.innings}</span>
          </div>
          <p className="mt-2.5 flex items-baseline gap-2">
            <span className="score-display text-3xl text-fg">
              {inn.runs}/{inn.wickets}
            </span>
            <span className="text-xs text-muted tnum">({inn.overs} ov)</span>
          </p>
          {inn.innings === 2 && inn.target !== null && (
            <p className="mt-1 text-[11px] text-muted tnum">Target {inn.target}</p>
          )}
        </div>
      ))}
    </div>
  );
}

function MomentList({ recap }: { recap: HighlightRecap }) {
  if (recap.moments.length === 0) return null;
  return (
    <section className="card p-4" aria-labelledby="recap-moments">
      <h2 id="recap-moments" className="text-sm font-bold text-fg">
        Three verified moments
      </h2>
      <div className="mt-2 divide-y divide-line/60">
        {recap.moments.map((m, idx) => (
          <details key={`${m.kind}-${m.innings}-${idx}`} className="group py-2.5 first:pt-0 last:pb-0">
            <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 rounded-lg text-sm text-fg marker:hidden [&::-webkit-details-marker]:hidden">
              <span className="flex min-w-0 items-start gap-2.5">
                <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-line bg-card2 text-[10px] font-bold text-accent tnum">
                  {idx + 1}
                </span>
                <span className="min-w-0">
                  <span className="block font-medium leading-snug">{m.text}</span>
                  <span className="mt-0.5 block text-[11px] text-muted">Innings {m.innings} · {m.team_name}</span>
                </span>
              </span>
              <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </summary>
            <div className="ml-8 mt-1.5 rounded-xl border border-line bg-card2 px-3 py-2.5 text-xs leading-relaxed text-muted">
              {m.over !== null && <p className="mb-1 font-semibold text-fg/85">Over {m.over} · Innings {m.innings}{m.seq !== null ? ` · Delivery seq ${m.seq}` : ''}</p>}
              {m.detail.length > 0 ? (
                <ul className="space-y-1">
                  {m.detail.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              ) : (
                <p>Verified from the stored ball-by-ball record.</p>
              )}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}

function OverChart({ recap }: { recap: HighlightRecap }) {
  const groups = useMemo(() => [1, 2].map((inn) => ({ innings: inn, points: recap.over_chart.filter((p) => p.innings === inn) })), [recap.over_chart]);
  const maxRuns = Math.max(1, ...recap.over_chart.map((p) => p.runs));
  return (
    <section className="card p-4" aria-labelledby="recap-chart">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="recap-chart" className="text-sm font-bold text-fg">
          Over-by-over scoring
        </h2>
        <span className="text-[11px] text-muted">Runs per over · W = wicket</span>
      </div>
      <div className="mt-3 space-y-4" role="img" aria-label={`Over-by-over scoring chart. ${recap.over_chart_text.slice(0, 12).join(' ')}`}>
        {groups.map(({ innings, points }) => (
          <div key={innings}>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Innings {innings}</p>
            {points.length === 0 ? (
              <p className="text-xs text-muted">No deliveries recorded.</p>
            ) : (
              <div className="space-y-1">
                {points.map((p) => (
                  <div key={`${p.innings}-${p.over}`} className="flex items-center gap-2 text-[11px]">
                    <span className="w-10 shrink-0 text-right text-muted tnum">Ov {p.over}</span>
                    <div className="relative h-4 flex-1 overflow-hidden rounded-md bg-card2">
                      <div
                        className={`h-full rounded-md ${p.wickets > 0 ? 'bg-wicket/70' : 'bg-accent/70'}`}
                        style={{ width: `${Math.max(3, Math.round((p.runs / maxRuns) * 100))}%` }}
                      />
                    </div>
                    <span className="w-14 shrink-0 text-right font-semibold text-fg tnum">
                      {p.runs}
                      {p.wickets > 0 ? ` · ${p.wickets}W` : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      <details className="mt-3 border-t border-line/60 pt-2.5 text-xs text-muted">
        <summary className="flex min-h-[36px] cursor-pointer items-center font-medium text-fg/85">
          Text equivalent of over-by-over chart
        </summary>
        <ul className="mt-1.5 space-y-0.5 leading-relaxed">
          {recap.over_chart_text.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}

export default function HighlightRecapPage() {
  const { matchId, cycle } = useParams<{ matchId: string; cycle: string }>();
  const cycleNum = Number(cycle);
  const [recap, setRecap] = useState<HighlightRecap | null>(null);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!matchId || !Number.isInteger(cycleNum) || cycleNum < 1) {
      setUnavailable('That match recap does not exist.');
      return;
    }
    setError(null);
    setUnavailable(null);
    try {
      const res = await apiClient.highlightRecap(matchId, cycleNum);
      setRecap(res);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setUnavailable(err.message || 'This match recap is not available.');
      } else {
        setError((err as any)?.message || 'Could not load the match recap.');
      }
    }
  }, [matchId, cycleNum]);

  useEffect(() => {
    void load();
  }, [load]);

  if (unavailable) {
    return (
      <PageShell>
        <div className="card p-6 text-center" role="status">
          <h1 className="text-lg font-bold text-fg">Recap unavailable</h1>
          <p className="mt-1.5 text-sm text-muted">{unavailable}</p>
          <p className="mt-1 text-xs text-muted">Archived recaps exist only for completed matches.</p>
          <Link to={matchId ? `/match/${matchId}` : '/match/demo'} className="btn-primary mt-4">
            Back to live
          </Link>
        </div>
      </PageShell>
    );
  }

  if (error && !recap) {
    return (
      <PageShell>
        <ErrorState message={error} onRetry={() => void load()} />
        <div className="mt-3 text-center">
          <Link to={matchId ? `/match/${matchId}` : '/match/demo'} className="text-sm text-muted hover:text-fg">
            ← Back to live
          </Link>
        </div>
      </PageShell>
    );
  }

  if (!recap) {
    return (
      <PageShell>
        <div className="space-y-3" role="status" aria-label="Loading match recap">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      </PageShell>
    );
  }

  const liveHref = `/match/${matchId ?? recap.match_id}`;
  const completed = recap.completed_at
    ? `${new Date(recap.completed_at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })} · ${formatTime(recap.completed_at)}`
    : 'Completed';

  return (
    <PageShell>
      <div className="mb-3 flex items-center justify-between gap-2">
        <Link to={liveHref} className="inline-flex min-h-[44px] items-center gap-1.5 text-sm text-muted hover:text-fg">
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Back to live
        </Link>
        <span className="rounded-full border border-line bg-card px-2.5 py-1 text-[11px] font-medium text-muted tnum">
          Cycle {recap.cycle} · Read-only recap
        </span>
      </div>

      <header className="card overflow-hidden">
        <div className="relative">
          <img src="/art/stadium-night.svg" alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: '72% 45%' }} />
          <div className="absolute inset-0 bg-gradient-to-r from-[#030d0a] via-[#030d0a]/85 to-[#030d0a]/35" aria-hidden="true" />
          <div className="relative p-5 sm:p-6">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-fg/70">Simulated T20 · Match {recap.cycle}</p>
            <h1 className="mt-1.5 text-2xl font-extrabold tracking-tight text-fg sm:text-3xl">
              {recap.teams[0]} <span className="font-semibold text-fg/55">vs</span> {recap.teams[1]}
            </h1>
            <p className="mt-2 inline-flex rounded-full border border-accent/35 bg-accent/12 px-3 py-1 text-sm font-semibold text-accent">
              {recap.result}
            </p>
            <p className="mt-2 text-xs text-fg/65 tnum">Completed {completed}</p>
          </div>
        </div>
      </header>

      <div className="mt-3 space-y-3">
        <InningsTotals recap={recap} />

        {(recap.top_batter || recap.best_bowling) && (
          <div className="grid gap-3 sm:grid-cols-2">
            {recap.top_batter && (
              <section className="card p-4" aria-label="Top batter">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Top batter</p>
                <p className="mt-1 text-base font-bold text-fg">{recap.top_batter.name}</p>
                <p className="mt-0.5 text-sm text-fg/85 tnum">
                  {recap.top_batter.runs} runs from {recap.top_batter.balls} balls
                </p>
                <p className="mt-1 text-[11px] text-muted tnum">
                  {recap.top_batter.fours} fours · {recap.top_batter.sixes} sixes · SR {recap.top_batter.strike_rate.toFixed(2)}
                </p>
              </section>
            )}
            {recap.best_bowling && (
              <section className="card p-4" aria-label="Best bowling">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Best bowling</p>
                <p className="mt-1 text-base font-bold text-fg">{recap.best_bowling.name}</p>
                <p className="mt-0.5 text-sm text-fg/85 tnum">
                  {recap.best_bowling.wickets}/{recap.best_bowling.runs} in {recap.best_bowling.overs} overs
                </p>
                <p className="mt-1 text-[11px] text-muted tnum">Economy {recap.best_bowling.economy.toFixed(2)}</p>
              </section>
            )}
          </div>
        )}

        <MomentList recap={recap} />
        <OverChart recap={recap} />

        {recap.summaries.length > 0 && (
          <section className="card p-4" aria-labelledby="recap-summaries">
            <h2 id="recap-summaries" className="text-sm font-bold text-fg">
              Stored innings summaries
            </h2>
            <div className="mt-2 space-y-3">
              {recap.summaries.map((s) => (
                <div key={s.innings}>
                  <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
                    Innings {s.innings}
                    <span className="rounded-full border border-line px-2 py-0.5 text-[10px] font-medium normal-case tracking-normal">
                      {s.phrased_by === 'ai' ? 'AI-phrased' : s.phrased_by === 'fallback' ? 'Key facts · AI fallback' : 'Key facts'}
                    </span>
                  </p>
                  <ul className="mt-1.5 space-y-1.5 text-sm text-fg/90">
                    {s.highlights.map((h, i) => (
                      <li key={i} className="flex gap-2">
                        <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${s.phrased_by === 'ai' ? 'bg-ai' : 'bg-accent'}`} aria-hidden="true" />
                        <span>{h.text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      <div className="mt-4 flex justify-center">
        <Link to={liveHref} className="btn-ghost">
          Back to live match
        </Link>
      </div>
    </PageShell>
  );
}
