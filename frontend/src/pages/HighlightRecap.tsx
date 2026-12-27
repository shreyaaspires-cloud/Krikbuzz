import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError, apiClient } from '../api';
import { BottomNav, ErrorState, Skeleton } from '../components';
import type { HighlightRecap } from '../types';
import { highlightPhotoFor } from '../utils';

function OverChart({ recap }: { recap: HighlightRecap }) {
  const groups = useMemo(
    () => [1, 2].map((inn) => ({ innings: inn, points: recap.over_chart.filter((p) => p.innings === inn) })),
    [recap.over_chart],
  );
  const maxRuns = Math.max(1, ...recap.over_chart.map((p) => p.runs));
  return (
    <details className="mt-6 rounded-2xl border border-line bg-card p-4">
      <summary className="flex min-h-[40px] cursor-pointer list-none items-center justify-between text-sm font-semibold text-fg">
        <span>Over-by-over scoring breakdown</span>
        <span className="text-xs font-normal text-muted">Show chart</span>
      </summary>
      <div className="mt-3 space-y-4" role="img" aria-label={`Over-by-over scoring chart. ${recap.over_chart_text.slice(0, 12).join(' ')}`}>
        {groups.map(({ innings, points }) => (
          <div key={innings}>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Innings {innings}</p>
            <div className="space-y-1">
              {points.map((p) => (
                <div key={`${p.innings}-${p.over}`} className="flex items-center gap-2 text-[11px]">
                  <span className="w-9 shrink-0 text-right text-muted tnum">Ov {p.over}</span>
                  <div className="relative h-3.5 flex-1 overflow-hidden rounded bg-card2">
                    <div
                      className={`h-full rounded ${p.wickets > 0 ? 'bg-wicket' : 'bg-accent'}`}
                      style={{ width: `${Math.max(4, (p.runs / maxRuns) * 100)}%` }}
                    />
                  </div>
                  <span className="w-12 shrink-0 text-right text-fg tnum">
                    {p.runs}
                    {p.wickets > 0 ? ` (${p.wickets}W)` : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      {recap.over_chart_text.length > 0 && (
        <details className="mt-3 border-t border-line/60 pt-2.5 text-xs text-muted">
          <summary className="flex min-h-[36px] cursor-pointer items-center font-medium text-fg">
            Text summary of overs
          </summary>
          <ul className="mt-1.5 space-y-1 pl-4 list-disc">
            {recap.over_chart_text.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </details>
      )}
    </details>
  );
}

/** Completed Match recap screen closely matching approved-mobile.png right panel. */
export default function HighlightRecapPage() {
  const { matchId = 'demo', cycle = '' } = useParams<{ matchId: string; cycle: string }>();
  const cycleNum = Number.parseInt(cycle, 10);
  const [recap, setRecap] = useState<HighlightRecap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!Number.isFinite(cycleNum) || cycleNum < 1) {
      setError('Invalid match number.');
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await apiClient.highlightRecap(matchId, cycleNum);
      setRecap(data);
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setError('This match recap is not available yet.');
      } else {
        setError((err as any)?.message || 'Could not load this match recap.');
      }
      setRecap(null);
    } finally {
      setLoading(false);
    }
  }, [matchId, cycleNum]);

  useEffect(() => {
    void load();
  }, [load]);

  const photo = Number.isFinite(cycleNum) && cycleNum > 0
    ? highlightPhotoFor(cycleNum)
    : '/art/recap-celebration.jpg';

  return (
    <div className="min-h-[100dvh] bg-bg">
      {/* Centered minimal header matching approved-mobile.png right panel */}
      <header className="sticky top-0 z-30 border-b border-line/70 bg-bg/95 backdrop-blur-sm">
        <div className="mx-auto grid h-14 max-w-xl grid-cols-[44px_1fr_auto] items-center gap-2 px-3 sm:px-4">
          <Link
            to={`/match/${matchId}`}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-fg hover:bg-card2"
            aria-label="Back to match"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
              <path d="M19 12H5M11 6l-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </Link>
          <h1 className="text-center text-[17px] font-bold tracking-tight text-fg">Match recap</h1>
          <span className="text-right text-[13px] font-medium text-muted tnum">
            {Number.isFinite(cycleNum) ? `Match ${cycleNum}` : ''}
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-xl px-4 pb-24 pt-4 sm:px-5 lg:pb-12">
        {loading && !recap ? (
          <div className="space-y-4" role="status" aria-label="Loading match recap">
            <Skeleton className="aspect-[16/10] w-full rounded-2xl" />
            <Skeleton className="h-10 w-3/4" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : error ? (
          <div className="mt-4 space-y-4">
            <ErrorState message={error} onRetry={() => void load()} />
            <Link to={`/match/${matchId}`} className="btn-primary w-full rounded-xl">
              Back to live match →
            </Link>
          </div>
        ) : recap ? (
          <article>
            {/* Candid celebration photo */}
            <div className="aspect-[16/10] overflow-hidden rounded-2xl bg-elevated">
              <img
                src={photo}
                alt={recap.result}
                className="h-full w-full object-cover object-top"
              />
            </div>

            {/* Quiet format label */}
            <p className="mt-5 text-[11px] font-semibold uppercase tracking-[0.09em] text-muted">
              FINAL <span className="mx-1.5 text-line2">/</span> T20
            </p>

            {/* Editorial serif result headline */}
            <h2 className="editorial-title mt-1.5 text-[32px] text-accent sm:text-[38px]">
              {recap.result}
            </h2>

            {/* Two clean final score rows */}
            <div className="mt-5 divide-y divide-line border-y border-line">
              {recap.innings.map((inn) => (
                <div key={inn.innings} className="flex items-center justify-between gap-3 py-3">
                  <span className="truncate text-[16px] font-medium text-fg">
                    {inn.batting_team_name}
                  </span>
                  <div className="flex shrink-0 items-baseline gap-4 tnum">
                    <span className="text-[20px] font-bold text-fg">
                      {inn.runs}/{inn.wickets}
                    </span>
                    <span className="w-12 text-right text-[14px] text-muted">
                      {inn.overs.endsWith('.0') ? inn.overs.slice(0, -2) : inn.overs} ov
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Three verified key moments with vertical pine timeline */}
            {recap.moments.length > 0 && (
              <section className="mt-6" aria-labelledby="key-moments-heading">
                <h3 id="key-moments-heading" className="text-[18px] font-bold text-fg">
                  Key moments
                </h3>
                <ol className="relative mt-3 space-y-1">
                  <span
                    className="absolute bottom-4 left-[5px] top-4 w-px bg-sage2"
                    aria-hidden="true"
                  />
                  {recap.moments.slice(0, 3).map((m, idx) => (
                    <li key={`${m.kind}-${m.innings}-${idx}`} className="relative pl-6">
                      <span
                        className="absolute left-[2px] top-[15px] h-[7px] w-[7px] rounded-full bg-accent"
                        aria-hidden="true"
                      />
                      <details className="group">
                        <summary className="flex min-h-[38px] cursor-pointer list-none items-baseline gap-3 py-1.5 text-[14px] text-fg">
                          <span className="w-10 shrink-0 text-[13px] font-medium text-muted tnum">
                            {m.over !== null ? `${Math.max(0, m.over - 1)}.6` : `In${m.innings}`}
                          </span>
                          <span className="min-w-0 flex-1 leading-snug">{m.text}</span>
                        </summary>
                        {m.detail.length > 0 && (
                          <div className="mb-2 ml-[52px] rounded-xl border border-line bg-card2 px-3 py-2 text-xs text-muted">
                            {m.detail.map((line, i) => (
                              <p key={i}>{line}</p>
                            ))}
                          </div>
                        )}
                      </details>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {/* Standout performers (restored from previous UI version) */}
            {(recap.top_batter || recap.best_bowling) && (
              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                {recap.top_batter && (
                  <section className="rounded-2xl border border-line bg-card p-4" aria-label="Top batter">
                    <p className="section-label">Top batter</p>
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
                  <section className="rounded-2xl border border-line bg-card p-4" aria-label="Best bowling">
                    <p className="section-label">Best bowling</p>
                    <p className="mt-1 text-base font-bold text-fg">{recap.best_bowling.name}</p>
                    <p className="mt-0.5 text-sm text-fg/85 tnum">
                      {recap.best_bowling.wickets}/{recap.best_bowling.runs} in {recap.best_bowling.overs} overs
                    </p>
                    <p className="mt-1 text-[11px] text-muted tnum">
                      Economy {recap.best_bowling.economy.toFixed(2)}
                    </p>
                  </section>
                )}
              </div>
            )}

            {/* Stored innings summaries (restored from previous UI version) */}
            {recap.summaries.length > 0 && (
              <section className="mt-6 rounded-2xl border border-line bg-card p-4" aria-labelledby="recap-summaries">
                <h3 id="recap-summaries" className="text-[16px] font-bold text-fg">
                  Innings summaries
                </h3>
                <div className="mt-3 space-y-4">
                  {recap.summaries.map((s) => (
                    <div key={s.innings}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-fg">Innings {s.innings}</span>
                        <span className="badge border-line bg-card2 text-muted">
                          {s.phrased_by === 'ai'
                            ? 'AI-phrased'
                            : s.phrased_by === 'fallback'
                              ? 'Key facts · AI fallback'
                              : 'Key facts'}
                        </span>
                      </div>
                      <ul className="mt-2 space-y-1.5 text-sm text-fg/90">
                        {s.highlights.map((h, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span
                              className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${
                                s.phrased_by === 'ai' ? 'bg-ai' : 'bg-accent'
                              }`}
                              aria-hidden="true"
                            />
                            <span>{h.text}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Primary deep-pine rounded-xl CTA matching approved-mobile.png */}
            <Link
              to={`/match/${matchId}`}
              className="mt-7 inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-accent px-5 text-[15px] font-semibold text-white transition-colors hover:bg-accent-hover"
            >
              Back to live match
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
                <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </Link>

            <OverChart recap={recap} />
          </article>
        ) : null}
      </main>

      <BottomNav />
    </div>
  );
}
