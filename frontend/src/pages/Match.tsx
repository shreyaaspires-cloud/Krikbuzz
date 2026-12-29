import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { API_BASE, ApiError, apiClient } from '../api';
import { useAuth } from '../auth';
import {
  BallChip,
  BallFeedItem,
  BottomNav,
  ConnectionLabel,
  EmptyState,
  ErrorState,
  LeaderboardList,
  LoginGate,
  ScoreSkeleton,
  ScoreStrip,
  Sheet,
  Skeleton,
  SummaryCard,
} from '../components';
import { MatchProvider, useMatch } from '../realtime';
import type { Ball, Bucket, ChatMessage, Prediction, Scorecard } from '../types';
import { BUCKETS, formatTime, initials, predictionStateInfo } from '../utils';
import { PredictionHistoryList } from './Profile';

type TabKey = 'live' | 'scorecard' | 'commentary' | 'predict' | 'chat';
const ALL_TABS: { key: TabKey; label: string }[] = [
  { key: 'live', label: 'Live' },
  { key: 'scorecard', label: 'Scorecard' },
  { key: 'commentary', label: 'Commentary' },
  { key: 'predict', label: 'Predict' },
  { key: 'chat', label: 'Chat' },
];
const DESKTOP_TABS: TabKey[] = ['live', 'scorecard', 'commentary'];

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : false,
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const handler = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);
  return isDesktop;
}

function useRetryCountdown(retryUntil: number | null, clear: () => void) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!retryUntil) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [retryUntil]);
  const remaining = retryUntil ? Math.max(0, Math.ceil((retryUntil - now) / 1000)) : 0;
  useEffect(() => {
    if (retryUntil && remaining <= 0) clear();
  }, [retryUntil, remaining, clear]);
  return remaining;
}

interface VoiceInputOptions {
  maxLength: number;
  active?: boolean;
  disabled?: boolean;
  actionLabel: string;
  onTranscript: (transcript: string, maxLength: number) => void;
}

function useVoiceInput({ maxLength, active = true, disabled = false, actionLabel, onTranscript }: VoiceInputOptions) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

  const speechSupported = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const w = window as any;
    return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
  }, []);

  const stop = useCallback(() => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      try {
        rec.onend = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.stop?.();
        rec.abort?.();
      } catch {
        // ignore stop race
      }
    }
    setListening(false);
  }, []);

  const clearFeedback = useCallback(() => {
    setError(null);
    setHint(null);
  }, []);

  useEffect(() => () => stop(), [stop]);

  useEffect(() => {
    if (!active || disabled) {
      stop();
      if (!active) setError(null);
    }
  }, [active, disabled, stop]);

  const toggle = useCallback(() => {
    if (disabled) return;
    if (listening) {
      stop();
      return;
    }
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      setError('Voice input requires HTTPS or localhost. Type your text instead.');
      setHint(null);
      return;
    }
    if (!speechSupported) {
      setError('Voice input is not supported in this browser. Try Chrome or Edge, or type instead.');
      setHint(null);
      return;
    }
    const w = window as any;
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    const rec = new SR();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event: any) => {
      const transcript = String(event.results?.[0]?.[0]?.transcript || '').trim();
      if (transcript) {
        onTranscriptRef.current(transcript, maxLength);
        setHint(`Voice transcript added. Review or edit it, then press ${actionLabel}.`);
        setError(null);
      }
      setListening(false);
    };
    rec.onend = () => {
      if (recognitionRef.current === rec) recognitionRef.current = null;
      setListening(false);
    };
    rec.onerror = (event: any) => {
      if (recognitionRef.current === rec) recognitionRef.current = null;
      setListening(false);
      const code = String(event?.error || '');
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        setError('Microphone permission was denied. Allow microphone access in your browser, or type instead.');
      } else if (code === 'no-speech') {
        setError('No speech detected. Tap the mic and try again, or type instead.');
      } else if (code === 'audio-capture') {
        setError('No microphone was found. Type instead.');
      } else if (code === 'network') {
        setError('Voice recognition needs a network connection. Type instead.');
      } else if (code !== 'aborted') {
        setError('Voice input stopped. Type instead.');
      }
    };
    recognitionRef.current = rec;
    setListening(true);
    setError(null);
    setHint(null);
    try {
      rec.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setError('Voice input could not start. Type instead.');
    }
  }, [actionLabel, disabled, listening, maxLength, speechSupported, stop]);

  return { speechSupported, listening, error, hint, toggle, stop, clearFeedback };
}

function MicIcon({ listening }: { listening: boolean }) {
  return (
    <span className="relative inline-flex items-center justify-center">
      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v3M9 21h6" strokeLinecap="round" />
      </svg>
      {listening && <span className="absolute -right-1 -top-1 h-2 w-2 animate-pulse rounded-full bg-live" aria-hidden="true" />}
    </span>
  );
}

function appendTranscript(prev: string, transcript: string, maxLength: number): string {
  const clean = transcript.trim();
  if (!clean) return prev;
  const base = prev.trim();
  const combined = base ? `${base} ${clean}` : clean;
  return combined.slice(0, maxLength);
}

/* ------------------------------------------------------------------ live */
function LivePanel({ onAsk, offline }: { onAsk: () => void; offline: boolean }) {
  const { state } = useMatch();
  const snapshot = state.snapshot!;

  const inningsBalls = useMemo(
    () =>
      state.balls
        .filter((b) => b.cycle === snapshot.cycle && b.innings === snapshot.innings)
        .slice(-30)
        .reverse(),
    [state.balls, snapshot.cycle, snapshot.innings],
  );

  // At exact X.0 overs (before next delivery), show the completed over labelled "Last over".
  const { overLabel, displayOverBalls, overRuns } = useMemo(() => {
    const innBalls = state.balls.filter((b) => b.cycle === snapshot.cycle && b.innings === snapshot.innings);
    if (snapshot.this_over.length > 0) {
      const runs = snapshot.this_over.reduce((sum, b) => sum + (b.runs || 0), 0);
      const legalCount = snapshot.this_over.filter((b) => b.is_legal).length;
      return {
        overLabel: legalCount === 6 ? 'Last over' : 'This over',
        displayOverBalls: snapshot.this_over.slice(-10),
        overRuns: runs,
      };
    }
    if (innBalls.length > 0) {
      const last = innBalls[innBalls.length - 1];
      const prev = innBalls.filter((b) => b.over === last.over);
      return {
        overLabel: 'Last over',
        displayOverBalls: prev.slice(-10),
        overRuns: prev.reduce((sum, b) => sum + (b.runs || 0), 0),
      };
    }
    return { overLabel: 'This over', displayOverBalls: [] as Ball[], overRuns: 0 };
  }, [snapshot.this_over, snapshot.cycle, snapshot.innings, state.balls]);

  const newestSeq = displayOverBalls[displayOverBalls.length - 1]?.seq;
  const summaries = state.summaries.filter((s) => s.cycle === snapshot.cycle);

  return (
    <div className="space-y-5 pt-2">
      {/* Batters hairline table — matching approved-mobile.png middle panel */}
      <section aria-label="Current batters">
        <table className="w-full text-left text-[15px]">
          <thead>
            <tr className="border-b border-line text-[12px] font-medium text-muted">
              <th className="py-2 font-medium">Batters</th>
              <th className="w-10 py-2 text-right font-medium">R</th>
              <th className="w-10 py-2 text-right font-medium">B</th>
              <th className="w-9 py-2 text-right font-medium">4s</th>
              <th className="w-9 py-2 text-right font-medium">6s</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {[snapshot.striker, snapshot.non_striker].map((batter, idx) => (
              <tr key={batter.id}>
                <td className="py-2.5 pr-2 font-medium text-fg">
                  <span className="truncate">{batter.name}</span>
                  {idx === 0 && <span className="ml-1 text-accent" aria-label="On strike">*</span>}
                </td>
                <td className="py-2.5 text-right font-semibold text-fg tnum">{batter.runs}</td>
                <td className="py-2.5 text-right text-muted tnum">{batter.balls}</td>
                <td className="py-2.5 text-right text-muted tnum">{batter.fours}</td>
                <td className="py-2.5 text-right text-muted tnum">{batter.sixes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Bowler hairline table */}
      {snapshot.bowler && (
        <section aria-label="Current bowler">
          <table className="w-full text-left text-[15px]">
            <thead>
              <tr className="border-b border-line text-[12px] font-medium text-muted">
                <th className="py-2 font-medium">Bowler</th>
                <th className="w-12 py-2 text-right font-medium">O</th>
                <th className="w-11 py-2 text-right font-medium">R</th>
                <th className="w-10 py-2 text-right font-medium">W</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-line">
                <td className="py-2.5 pr-2 font-medium text-fg">{snapshot.bowler.name}</td>
                <td className="py-2.5 text-right text-muted tnum">{snapshot.bowler.overs}</td>
                <td className="py-2.5 text-right text-muted tnum">{snapshot.bowler.runs}</td>
                <td className="py-2.5 text-right font-semibold text-fg tnum">{snapshot.bowler.wickets}</td>
              </tr>
            </tbody>
          </table>
        </section>
      )}

      {/* Free hit notice (restored from previous UI version) */}
      {snapshot.free_hit && (
        <div
          className="rounded-xl border border-warn/30 bg-warnbg px-3.5 py-2 text-xs font-semibold text-warn"
          role="status"
        >
          Free hit active — wickets are suppressed on this delivery.
        </div>
      )}

      {/* Last over / This over row with flat chips */}
      <section aria-label={overLabel}>
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-[16px] font-bold text-fg">{overLabel}</h2>
          {displayOverBalls.length > 0 && (
            <span className="text-[13px] font-medium text-muted tnum">
              {overRuns} run{overRuns === 1 ? '' : 's'}
            </span>
          )}
        </div>
        {displayOverBalls.length === 0 ? (
          <p className="mt-2.5 text-sm text-muted">Waiting for the first delivery.</p>
        ) : (
          <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
            {displayOverBalls.map((ball) => (
              <BallChip key={ball.seq} ball={ball} animate={ball.seq === newestSeq} />
            ))}
          </div>
        )}
      </section>

      {/* Pale sage Ask the match button matching approved-mobile.png */}
      <button
        type="button"
        onClick={onAsk}
        disabled={offline}
        className="btn-ai w-full justify-between px-4 py-3 text-[15px] font-semibold"
        title={offline ? 'Reconnect to ask the match' : 'Ask the match'}
      >
        <span className="flex items-center gap-2.5">
          <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
            <path d="M5 6h14a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H9l-4 3.5V7a1 1 0 0 1 1-1Z" strokeLinejoin="round" />
          </svg>
          Ask the match
        </span>
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
          <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {/* Innings summaries when present */}
      {summaries.map((s) => (
        <SummaryCard key={`${s.cycle}-${s.innings}`} summary={s} />
      ))}

      {/* Commentary preview / feed */}
      <section aria-label="Ball by ball commentary">
        <h2 className="text-[16px] font-bold text-fg">Commentary</h2>
        {inningsBalls.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Commentary appears with every delivery.</p>
        ) : (
          <ul className="mt-1">
            {inningsBalls.slice(0, 12).map((ball) => (
              <BallFeedItem key={ball.seq} ball={ball} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------- scorecard */
function ScorecardPanel() {
  const { matchId, state } = useMatch();
  const snapshot = state.snapshot!;
  const [card, setCard] = useState<Scorecard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cachedNote, setCachedNote] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_BASE}/api/matches/${encodeURIComponent(matchId)}/scorecard`, { headers: { Accept: 'application/json' } })
      .then(async (res) => {
        const cachedAt = res.headers.get('X-KB-Cached-At');
        if (!res.ok) throw new Error(`Could not load scorecard (${res.status})`);
        const data = (await res.json()) as Scorecard;
        if (cancelled) return;
        setCard(data);
        setCachedNote(cachedAt);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || 'Could not load the scorecard.');
      });
    return () => {
      cancelled = true;
    };
  }, [matchId, snapshot.cycle, snapshot.innings, snapshot.score.balls, tick]);

  if (error && !card) return <ErrorState message={error} onRetry={() => setTick((t) => t + 1)} />;
  if (!card) {
    return (
      <div className="space-y-4 pt-3" role="status" aria-label="Loading scorecard">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-52 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-5 pt-3">
      {cachedNote && (
        <p className="rounded-xl border border-warn/25 bg-warnbg px-3.5 py-2 text-xs text-warn" role="status">
          Showing saved scorecard from {formatTime(cachedNote)}.
        </p>
      )}
      {error && !cachedNote && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-card2 px-3.5 py-2 text-xs text-muted">
          <span>{error}</span>
          <button type="button" className="!min-h-[32px] font-semibold text-accent underline" onClick={() => setTick((t) => t + 1)}>
            Retry
          </button>
        </div>
      )}

      <div className="flex items-baseline justify-between gap-2 border-b border-line pb-3">
        <div>
          <h2 className="text-[15px] font-bold text-fg">
            {card.batting_team_name} · Innings {card.innings}
          </h2>
          <p className="text-xs text-muted tnum">
            {card.total.overs} ov · CRR {card.total.run_rate.toFixed(2)}
            {card.total.target !== null ? ` · Target ${card.total.target}` : ''}
            {card.total.required_rate !== null ? ` · RRR ${card.total.required_rate.toFixed(2)}` : ''}
          </p>
        </div>
        <span className="score-display text-2xl text-accent">
          {card.total.runs}/{card.total.wickets}
        </span>
      </div>

      <section aria-label="Batting scorecard" className="overflow-x-auto">
        <table className="w-full min-w-[340px] text-left text-sm">
          <thead>
            <tr className="border-b border-line text-[12px] font-medium text-muted">
              <th className="py-2 font-medium">Batter</th>
              <th className="w-9 py-2 text-right font-medium">R</th>
              <th className="w-9 py-2 text-right font-medium">B</th>
              <th className="w-8 py-2 text-right font-medium">4s</th>
              <th className="w-8 py-2 text-right font-medium">6s</th>
              <th className="w-12 py-2 text-right font-medium">SR</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {card.batting.map((b) => {
              const onStrike = b.id === snapshot.striker.id && !b.out;
              return (
                <tr key={b.id}>
                  <td className="py-2.5 pr-2">
                    <span className="block font-medium text-fg">
                      {b.name}
                      {onStrike && <span className="ml-1 text-accent">*</span>}
                    </span>
                    <span className={`block text-[12px] ${b.out ? 'text-muted' : 'text-accent'}`}>
                      {b.how_out}
                    </span>
                  </td>
                  <td className="py-2.5 text-right font-semibold text-fg tnum">{b.runs}</td>
                  <td className="py-2.5 text-right text-muted tnum">{b.balls}</td>
                  <td className="py-2.5 text-right text-muted tnum">{b.fours}</td>
                  <td className="py-2.5 text-right text-muted tnum">{b.sixes}</td>
                  <td className="py-2.5 text-right text-xs text-muted tnum">{b.strike_rate.toFixed(1)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="mt-2 space-y-1.5 border-t border-line pt-3 text-sm">
          <div className="flex justify-between">
            <span className="text-muted">Extras</span>
            <span className="font-medium text-fg tnum">
              {card.extras.total}{' '}
              <span className="text-xs text-muted">(wd {card.extras.wides}, nb {card.extras.no_balls})</span>
            </span>
          </div>
          <div className="flex justify-between font-bold text-fg">
            <span>Total</span>
            <span className="tnum">
              {card.total.runs}/{card.total.wickets} ({card.total.overs} ov)
            </span>
          </div>
          {card.yet_to_bat.length > 0 && (
            <p className="pt-2 text-xs leading-relaxed text-muted">
              <span className="font-semibold text-fg">Yet to bat:</span> {card.yet_to_bat.map((p) => p.name).join(', ')}
            </p>
          )}
        </div>
      </section>

      <section aria-label="Bowling scorecard" className="overflow-x-auto pt-1">
        <h3 className="mb-1 text-[15px] font-bold text-fg">Bowling</h3>
        {card.bowling.length === 0 ? (
          <p className="text-sm text-muted">No balls bowled yet.</p>
        ) : (
          <table className="w-full min-w-[300px] text-left text-sm">
            <thead>
              <tr className="border-b border-line text-[12px] font-medium text-muted">
                <th className="py-2 font-medium">Bowler</th>
                <th className="w-11 py-2 text-right font-medium">O</th>
                <th className="w-10 py-2 text-right font-medium">R</th>
                <th className="w-9 py-2 text-right font-medium">W</th>
                <th className="w-12 py-2 text-right font-medium">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {card.bowling.map((b) => (
                <tr key={b.id}>
                  <td className="py-2.5 pr-2 font-medium text-fg">{b.name}</td>
                  <td className="py-2.5 text-right text-muted tnum">{b.overs}</td>
                  <td className="py-2.5 text-right text-muted tnum">{b.runs}</td>
                  <td className="py-2.5 text-right font-semibold text-fg tnum">{b.wickets}</td>
                  <td className="py-2.5 text-right text-xs text-muted tnum">{b.economy.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------ commentary */
function CommentaryPanel() {
  const { state } = useMatch();
  const snapshot = state.snapshot!;
  const [filter, setFilter] = useState<'all' | 'key'>('all');
  const allBalls = useMemo(
    () =>
      state.balls
        .filter((b) => b.cycle === snapshot.cycle && b.innings === snapshot.innings)
        .slice(-60)
        .reverse(),
    [state.balls, snapshot.cycle, snapshot.innings],
  );
  const balls = useMemo(
    () => (filter === 'key' ? allBalls.filter((b) => b.wicket || b.runs_bat === 4 || b.runs_bat === 6) : allBalls),
    [allBalls, filter],
  );
  const aiCount = useMemo(
    () => allBalls.filter((b) => b.commentary_status === 'ai').length,
    [allBalls],
  );

  if (allBalls.length === 0) {
    return (
      <div className="pt-4">
        <EmptyState title="No commentary yet." hint="Lines appear as soon as the first ball is bowled." />
      </div>
    );
  }

  return (
    <section className="pt-3" aria-label="Ball commentary">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-xs text-muted tnum">
          Innings {snapshot.innings} · {allBalls.length} deliveries
          {aiCount > 0 ? ` · ${aiCount} AI` : ' · Fact-based feed'}
        </span>
        <div className="inline-flex rounded-full border border-line bg-card2 p-0.5" role="group" aria-label="Filter commentary">
          {(
            [
              { key: 'all', label: 'All' },
              { key: 'key', label: '4s · 6s · W' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.key}
              type="button"
              className={`!min-h-[32px] rounded-full px-3 text-xs font-medium transition-colors ${
                filter === opt.key ? 'bg-card text-fg shadow-card' : 'text-muted hover:text-fg'
              }`}
              onClick={() => setFilter(opt.key)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {balls.length === 0 ? (
        <EmptyState title="No boundaries or wickets in recent deliveries." hint="Switch to All to see every ball." />
      ) : (
        <ul>
          {balls.map((ball) => (
            <BallFeedItem key={ball.seq} ball={ball} />
          ))}
        </ul>
      )}
    </section>
  );
}

/* --------------------------------------------------------------- predict */
function PredictPanel({ offline }: { offline: boolean }) {
  const { matchId, state, refreshSnapshot } = useMatch();
  const { user, token } = useAuth();
  const snapshot = state.snapshot!;
  const target = snapshot.predictionTarget;
  const [mine, setMine] = useState<Prediction[]>([]);
  const [selected, setSelected] = useState<Bucket | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryUntil, setRetryUntil] = useState<number | null>(null);
  const remaining = useRetryCountdown(retryUntil, () => {
    setRetryUntil(null);
    setError(null);
  });

  useEffect(() => {
    setSelected(null);
    setMessage(null);
    setError(null);
  }, [target?.innings, target?.over, snapshot.cycle]);

  const loadMine = useCallback(async () => {
    if (!token || offline) return;
    try {
      const res = await apiClient.predictionsMe(matchId);
      setMine(res.predictions);
    } catch {
      // keep existing state
    }
  }, [matchId, token, offline]);

  useEffect(() => {
    void loadMine();
  }, [loadMine, state.leaderboardVersion, target?.over, snapshot.cycle, snapshot.innings]);

  const current = mine.filter((p) => p.cycle === snapshot.cycle && p.innings === snapshot.innings);
  const submitted = target ? current.find((p) => p.over === target.over) : undefined;
  const activeOverPrediction = current.find(
    (p) => p.over === snapshot.current_over && (p.status === 'pending' || p.over_state === 'started'),
  );

  async function submit() {
    if (!target || !selected || submitting || remaining > 0 || offline) return;
    setError(null);
    setMessage(null);
    setSubmitting(true);
    try {
      await apiClient.predict(matchId, target.innings, target.over, selected);
      setMessage(`Saved: Over ${target.over} → ${selected.replace('-', '–')} runs.`);
      setSelected(null);
      await loadMine();
      void refreshSnapshot();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          setError('Too many attempts.');
          setRetryUntil(Date.now() + (err.retryAfter ?? 5) * 1000);
        } else {
          setError(err.message);
        }
        if (err.status === 409) {
          await loadMine();
          void refreshSnapshot();
        }
      } else {
        setError('Could not save your prediction.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="card p-4" aria-label="Predict the next over">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-bold text-fg">Predict next over</h2>
          <p className="text-xs text-muted">Free points · Exact +10 · Adjacent +3</p>
        </div>
        {target && !offline ? (
          <span className="badge border-sage2 bg-sage text-accent">Open</span>
        ) : (
          <span className="badge border-line bg-card2 text-muted">Locked</span>
        )}
      </div>

      {activeOverPrediction && (
        <div className="mt-3 rounded-xl border border-warn/30 bg-warnbg px-3 py-2 text-xs text-warn">
          Over {activeOverPrediction.over} locked · picked {activeOverPrediction.bucket.replace('-', '–')} runs
        </div>
      )}

      {offline ? (
        <p className="mt-3 rounded-xl border border-line bg-card2 p-3 text-xs text-muted">
          Reconnect to submit predictions.
        </p>
      ) : target ? (
        <div className="mt-3 space-y-3">
          <div className="flex items-baseline justify-between border-t border-line pt-3">
            <span className="text-lg font-bold text-fg tnum">Over {target.over}</span>
            <span className="text-xs text-muted">Innings {target.innings}</span>
          </div>
          {!user ? (
            <LoginGate message="Log in to predict the next over." />
          ) : user.role === 'admin' ? (
            <p className="text-xs text-muted">Predictions are for fan accounts only.</p>
          ) : submitted ? (
            <div className="rounded-xl border border-sage2 bg-sage p-3 text-sm text-accent">
              Submitted: <strong>{submitted.bucket.replace('-', '–')} runs</strong> for Over {submitted.over}.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Runs bucket">
                {BUCKETS.map((bucket) => (
                  <button
                    key={bucket}
                    type="button"
                    role="radio"
                    aria-checked={selected === bucket}
                    className={`bucket-card ${selected === bucket ? 'bucket-card-active' : ''}`}
                    disabled={submitting || remaining > 0}
                    onClick={() => {
                      setSelected(bucket);
                      setError(null);
                    }}
                  >
                    {bucket.replace('-', '–')}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="btn-primary w-full rounded-xl"
                disabled={!selected || submitting || remaining > 0}
                onClick={() => void submit()}
              >
                {submitting ? 'Submitting…' : selected ? `Submit (${selected.replace('-', '–')})` : 'Select a range'}
              </button>
              {remaining > 0 && <p className="text-center text-xs text-warn">Retry in {remaining}s.</p>}
              {error && <p className="text-xs text-wicket" role="alert">{error}</p>}
              {message && <p className="text-xs text-accent" role="status">{message}</p>}
            </>
          )}
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted">No over open for predictions right now.</p>
      )}

      {user && current.some((p) => p.over !== target?.over) && (
        <div className="mt-4 border-t border-line pt-3">
          <h3 className="section-label mb-1">Your picks this innings</h3>
          <PredictionHistoryList history={current.filter((p) => p.over !== target?.over).slice(0, 4)} />
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ chat */
function ChatPanel({ compact = false, offline }: { compact?: boolean; offline: boolean }) {
  const { matchId, state, appendChat } = useMatch();
  const { user } = useAuth();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ kind: 'blocked' | 'unavailable' | 'rate' | 'other'; message: string; retryText?: string } | null>(null);
  const [retryUntil, setRetryUntil] = useState<number | null>(null);
  const [nearBottom, setNearBottom] = useState(true);
  const remaining = useRetryCountdown(retryUntil, () => {
    setRetryUntil(null);
    setError((prev) => (prev?.kind === 'rate' ? null : prev));
  });
  const listRef = useRef<HTMLDivElement>(null);
  const submittingRef = useRef(false);
  const forceScrollRef = useRef(false);
  const voiceDisabled = busy || remaining > 0 || offline || !user || user.role !== 'fan';
  const voice = useVoiceInput({
    maxLength: 200,
    active: !offline,
    disabled: voiceDisabled,
    actionLabel: 'Send',
    onTranscript: (transcript, maxLen) => setText((prev) => appendTranscript(prev, transcript, maxLen)),
  });

  useEffect(() => {
    const el = listRef.current;
    if (el && (nearBottom || forceScrollRef.current)) {
      el.scrollTop = el.scrollHeight;
      forceScrollRef.current = false;
    }
  }, [state.chat.length, nearBottom]);

  async function reconcileSentMessage(trimmed: string): Promise<boolean> {
    if (!user) return false;
    try {
      const history = await apiClient.chat(matchId);
      const now = Date.now();
      const found = [...history.messages].reverse().find((m) => {
        if (m.user_id !== user.id || m.text.trim() !== trimmed) return false;
        const ts = Date.parse(m.at);
        return Number.isNaN(ts) || now - ts < 30_000;
      });
      if (!found) return false;
      forceScrollRef.current = true;
      appendChat(found);
      setText('');
      return true;
    } catch {
      return false;
    }
  }

  async function sendMessage(raw: string) {
    const trimmed = raw.trim();
    if (!trimmed || submittingRef.current || !user || user.role !== 'fan' || remaining > 0 || offline) return;
    voice.stop();
    voice.clearFeedback();
    submittingRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.postChat(matchId, trimmed);
      forceScrollRef.current = true;
      appendChat({ id: res.id, name: res.name, text: res.text, at: res.at, user_id: res.user_id });
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          setError({ kind: 'rate', message: 'Rate limit reached (5 messages / 10s).' });
          setRetryUntil(Date.now() + (err.retryAfter ?? 10) * 1000);
        } else if (err.status === 503) {
          setError({ kind: 'unavailable', message: err.message, retryText: trimmed });
        } else if (err.status === 422) {
          setError({ kind: 'blocked', message: err.message });
        } else if (err.status === 0 || err.status >= 500) {
          // Reconcile against chat history before offering Retry, preventing duplicate posts.
          const reconciled = await reconcileSentMessage(trimmed);
          if (!reconciled) {
            setError({ kind: 'other', message: err.message, retryText: trimmed });
          }
        } else {
          setError({ kind: 'other', message: err.message, retryText: trimmed });
        }
      } else {
        const reconciled = await reconcileSentMessage(trimmed);
        if (!reconciled) {
          setError({ kind: 'other', message: 'Could not send message.', retryText: trimmed });
        }
      }
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="card flex flex-col overflow-hidden" aria-label="Fan Chat">
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <div className="flex items-center gap-2">
          <h2 className="text-[15px] font-bold text-fg">Fan Chat</h2>
          <span className="text-[11px] text-muted">Moderated</span>
        </div>
        {state.online !== null ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-muted tnum">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
            {state.online} online
          </span>
        ) : (
          <span className="text-[11px] text-muted">{offline ? 'Offline' : '—'}</span>
        )}
      </div>

      <div
        ref={listRef}
        onScroll={() => {
          const el = listRef.current;
          if (el) setNearBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 72);
        }}
        className={`flex-1 space-y-2.5 overflow-y-auto bg-card2/60 p-3 ${
          compact ? 'h-56' : 'h-[min(45dvh,360px)] min-h-[180px]'
        }`}
        role="log"
        aria-live="polite"
      >
        {state.chat.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted">No messages yet. Say hello.</p>
        ) : (
          state.chat.map((m: ChatMessage) => {
            const isOwn = Boolean(user && m.user_id && m.user_id === user.id);
            return (
              <div key={m.id} className={`flex items-end gap-2 ${isOwn ? 'justify-end' : 'justify-start'}`}>
                {!isOwn && (
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-sage2 bg-sage text-[10px] font-semibold text-accent">
                    {initials(m.name)}
                  </span>
                )}
                <div
                  className={`max-w-[82%] rounded-2xl border px-3 py-2 text-sm ${
                    isOwn ? 'border-sage2 bg-sage text-fg' : 'border-line bg-card text-fg'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 text-[10px] text-muted">
                    <span className={`font-semibold ${isOwn ? 'text-accent' : 'text-fg'}`}>{isOwn ? 'You' : m.name}</span>
                    <span className="tnum">{formatTime(m.at)}</span>
                  </div>
                  <p className="mt-0.5 whitespace-pre-wrap break-words leading-snug">{m.text}</p>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="border-t border-line bg-card p-3">
        {offline ? (
          <p className="text-center text-xs text-muted">Reconnect to send chat messages. Drafts stay safe.</p>
        ) : !user ? (
          <LoginGate message="Log in to join the fan chat." />
        ) : user.role === 'admin' ? (
          <p className="text-center text-xs text-muted">Chat posting requires a fan account.</p>
        ) : (
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              void sendMessage(text);
            }}
            className="space-y-2"
          >
            {error && (
              <div
                role="alert"
                className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                  error.kind === 'unavailable' || error.kind === 'rate'
                    ? 'border-warn/30 bg-warnbg text-warn'
                    : 'border-wicket/30 bg-wicketbg text-wicket'
                }`}
              >
                <span>
                  {error.message}
                  {error.kind === 'rate' && remaining > 0 ? ` Retry in ${remaining}s.` : ''}
                </span>
                {error.retryText && !busy && remaining === 0 && (
                  <button
                    type="button"
                    className="!min-h-[28px] shrink-0 font-semibold underline"
                    onClick={() => void sendMessage(error.retryText!)}
                  >
                    Retry
                  </button>
                )}
              </div>
            )}
            {voice.error && (
              <p className="rounded-xl border border-wicket/30 bg-wicketbg px-3 py-2 text-xs text-wicket" role="alert">
                {voice.error}
              </p>
            )}
            {voice.listening && (
              <p className="text-xs font-medium text-accent" role="status">
                Listening… speak your message. Transcript fills the box for review before sending.
              </p>
            )}
            {voice.hint && !voice.listening && !voice.error && (
              <p className="text-xs text-accent" role="status">
                {voice.hint}
              </p>
            )}
            <div className="flex items-end gap-2">
              <textarea
                rows={1}
                className="input max-h-24 flex-1 resize-none py-2.5 text-sm"
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  if (voice.hint) voice.clearFeedback();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage(text);
                  }
                }}
                maxLength={200}
                placeholder="Write or speak a message…"
                aria-label="Chat message"
                disabled={busy || remaining > 0}
              />
              <button
                type="button"
                className={`btn !min-h-[44px] !min-w-[44px] shrink-0 rounded-xl !px-0 ${
                  voice.listening
                    ? 'border border-live bg-wicketbg text-live'
                    : voice.speechSupported
                      ? 'border border-line2 bg-card text-fg hover:border-accent/50 hover:bg-card2'
                      : 'border border-line bg-card2 text-muted/70'
                }`}
                onClick={voice.toggle}
                disabled={busy || remaining > 0}
                aria-label={voice.listening ? 'Stop voice input' : 'Speak message'}
                aria-pressed={voice.listening}
                title={
                  voice.speechSupported
                    ? voice.listening
                      ? 'Stop voice input'
                      : 'Voice message (fills box for review)'
                    : 'Voice input unavailable in this browser'
                }
              >
                <MicIcon listening={voice.listening} />
              </button>
              <button
                type="submit"
                className="btn-primary !min-w-[44px] shrink-0 rounded-xl !px-3.5"
                disabled={busy || remaining > 0 || text.trim().length === 0}
              >
                {busy ? '…' : 'Send'}
              </button>
            </div>
            <div className="flex justify-between text-[11px] text-muted">
              <span>
                {busy
                  ? 'Checking moderation…'
                  : voice.listening
                    ? 'Listening… tap the mic to stop'
                    : 'Enter to send · Mic fills draft · 5 / 10s'}
              </span>
              <span className="tnum">{text.length}/200</span>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------- ask */
const SUGGESTED_QUESTIONS = [
  'Who is the top scorer?',
  'What is the current run rate?',
  'Who do you think will win?',
  'What happened in the last over?',
  'How many sixes have been hit?',
  'Who has taken the most wickets?',
];

interface AskTurn {
  id: string;
  question: string;
  answer?: string;
  supported?: boolean;
  source?: 'verified_sql' | 'intent_llm' | 'unsupported';
  cycle?: number;
  innings?: number;
  staleNote?: string;
  error?: string;
  pending?: boolean;
}

function AskSheet({ open, onClose, offline }: { open: boolean; onClose: () => void; offline: boolean }) {
  const { matchId, state } = useMatch();
  const { user } = useAuth();
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const [busy, setBusy] = useState(false);
  const [retryUntil, setRetryUntil] = useState<number | null>(null);
  const [lastPlayer, setLastPlayer] = useState<string | null>(null);
  const remaining = useRetryCountdown(retryUntil, () => setRetryUntil(null));
  const listRef = useRef<HTMLDivElement>(null);
  const submittingRef = useRef(false);
  const lastPlayerRef = useRef<string | null>(null);
  const snapshotRef = useRef(state.snapshot);
  snapshotRef.current = state.snapshot;
  const voiceDisabled = busy || remaining > 0 || offline || !open || !user || user.role !== 'fan';
  const voice = useVoiceInput({
    maxLength: 300,
    active: open && !offline,
    disabled: voiceDisabled,
    actionLabel: 'Ask',
    onTranscript: (transcript, maxLen) => setQuestion((prev) => appendTranscript(prev, transcript, maxLen)),
  });

  function handleClose() {
    voice.stop();
    onClose();
  }

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns.length, busy, open]);

  async function ask(rawQ: string, retryId?: string) {
    const trimmed = rawQ.trim();
    if (!trimmed || submittingRef.current || !user || user.role !== 'fan' || remaining > 0 || offline) return;
    voice.stop();
    voice.clearFeedback();
    submittingRef.current = true;
    setBusy(true);
    const id = retryId || `ask-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const startedSnap = snapshotRef.current;
    const startedCycle = startedSnap?.cycle;
    const startedInnings = startedSnap?.innings;
    if (retryId) {
      setTurns((prev) =>
        prev.map((t) => (t.id === id ? { ...t, pending: true, error: undefined, staleNote: undefined } : t)),
      );
    } else {
      setTurns((prev) => [...prev, { id, question: trimmed, pending: true, cycle: startedCycle, innings: startedInnings }]);
      setQuestion('');
    }
    try {
      const res = await apiClient.askDetailed(matchId, trimmed, lastPlayerRef.current);
      const current = snapshotRef.current;
      const movedOn =
        current &&
        startedCycle !== undefined &&
        startedInnings !== undefined &&
        (current.cycle !== startedCycle || current.innings !== startedInnings);
      const staleNote = movedOn
        ? `The match moved to cycle ${current!.cycle} (innings ${current!.innings}) while this answer was prepared. This reflects cycle ${startedCycle} (innings ${startedInnings}).`
        : undefined;
      if (!staleNote && res.player) {
        lastPlayerRef.current = res.player;
        setLastPlayer(res.player);
      }
      setTurns((prev) =>
        prev.map((t) =>
          t.id === id
            ? { ...t, pending: false, answer: res.answer, supported: res.supported, source: res.source, staleNote }
            : t,
        ),
      );
    } catch (err) {
      let msg = 'Could not get an answer.';
      if (err instanceof ApiError) {
        if (err.status === 429) {
          const s = err.retryAfter ?? 60;
          msg = `Limit reached. Try again in ${s}s.`;
          setRetryUntil(Date.now() + s * 1000);
        } else {
          msg = err.message;
        }
      }
      setTurns((prev) => prev.map((t) => (t.id === id ? { ...t, pending: false, error: msg } : t)));
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onClose={handleClose} title="Ask the match" subtitle="Verified live stats from this fixture" flush>
      {offline ? (
        <div className="p-5 text-center text-sm text-muted">Reconnect to ask questions about this live match.</div>
      ) : !user ? (
        <div className="p-4">
          <LoginGate message="Log in to ask questions about the match." />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div ref={listRef} className="min-h-[200px] flex-1 space-y-3 overflow-y-auto p-4">
            {turns.length === 0 ? (
              <div className="space-y-3">
                <p className="rounded-2xl border border-sage2 bg-sage/60 p-3.5 text-sm text-fg">
                  Ask about scores, batters, bowlers, boundaries, required rate, or who currently holds the advantage.
                </p>
                <div className="flex flex-wrap gap-2">
                  {SUGGESTED_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      className="!min-h-[38px] rounded-full border border-line2 bg-card px-3 text-xs font-medium text-fg hover:border-accent hover:bg-sage/40"
                      onClick={() => void ask(q)}
                      disabled={busy || remaining > 0 || user.role === 'admin'}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              turns.map((turn) => (
                <div key={turn.id} className="space-y-2">
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-md border border-sage2 bg-sage px-3.5 py-2 text-sm text-fg">
                      {turn.question}
                    </div>
                  </div>
                  <div className="rounded-2xl rounded-bl-md border border-line bg-card px-3.5 py-2.5 text-sm">
                    {turn.pending ? (
                      <div className="flex items-center gap-1.5 py-0.5 text-xs text-muted">
                        <span className="h-1.5 w-1.5 animate-dot-bounce rounded-full bg-accent" />
                        <span className="h-1.5 w-1.5 animate-dot-bounce rounded-full bg-accent [animation-delay:140ms]" />
                        <span className="h-1.5 w-1.5 animate-dot-bounce rounded-full bg-accent [animation-delay:280ms]" />
                        <span className="ml-1">Checking match data…</span>
                      </div>
                    ) : turn.error ? (
                      <div className="space-y-1.5 text-xs text-wicket">
                        <p>{turn.error}</p>
                        <button type="button" className="!min-h-[28px] font-semibold underline" onClick={() => void ask(turn.question, turn.id)}>
                          Retry
                        </button>
                      </div>
                    ) : (
                      <>
                        <span className="mb-1 inline-block rounded-full bg-card2 px-2 py-0.5 text-[10px] font-semibold text-muted">
                          {turn.supported === false
                            ? 'Unsupported'
                            : turn.source === 'intent_llm'
                              ? 'AI-interpreted · SQL stats'
                              : 'Verified match data'}
                        </span>
                        <p className="leading-relaxed text-fg">{turn.answer}</p>
                        {turn.cycle !== undefined && turn.innings !== undefined && (
                          <p className="mt-1.5 text-[11px] text-muted tnum">
                            Answered for cycle {turn.cycle} · innings {turn.innings}
                          </p>
                        )}
                        {turn.staleNote && (
                          <p className="mt-2 rounded-lg border border-warn/35 bg-warnbg px-2.5 py-1.5 text-[11px] leading-snug text-warn" role="status">
                            {turn.staleNote}
                          </p>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="border-t border-line bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {user.role === 'admin' ? (
              <p className="text-center text-xs text-muted">Ask the match requires a fan account.</p>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void ask(question);
                }}
                className="space-y-2"
              >
                {!busy && turns.length > 0 && (
                  <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                    {(lastPlayer
                      ? ['How many sixes has he hit?', 'How many fours has he hit?', 'What are his stats?']
                      : ['What happened in the last over?', 'Current run rate?', 'Who has taken the most wickets?']
                    ).map((q) => (
                      <button
                        key={q}
                        type="button"
                        className="!min-h-[34px] shrink-0 rounded-full border border-line bg-card2 px-3 text-[11px] font-medium text-fg hover:border-accent"
                        onClick={() => void ask(q)}
                        disabled={remaining > 0}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                )}
                {voice.error && (
                  <p className="rounded-xl border border-wicket/30 bg-wicketbg px-3 py-2 text-xs text-wicket" role="alert">
                    {voice.error}
                  </p>
                )}
                {voice.listening && (
                  <p className="text-xs font-medium text-accent" role="status">
                    Listening… speak your question. Transcript fills the box for review before asking.
                  </p>
                )}
                {voice.hint && !voice.listening && !voice.error && (
                  <p className="text-xs text-accent" role="status">
                    {voice.hint}
                  </p>
                )}
                <div className="flex items-end gap-2">
                  <textarea
                    rows={1}
                    className="input max-h-24 flex-1 resize-none py-2.5 text-sm"
                    value={question}
                    onChange={(e) => {
                      setQuestion(e.target.value);
                      if (voice.hint) voice.clearFeedback();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void ask(question);
                      }
                    }}
                    maxLength={300}
                    placeholder="Ask or speak a question…"
                    aria-label="Your question"
                    disabled={busy || remaining > 0}
                  />
                  <button
                    type="button"
                    className={`btn !min-h-[44px] !min-w-[44px] shrink-0 rounded-xl !px-0 ${
                      voice.listening
                        ? 'border border-live bg-wicketbg text-live'
                        : voice.speechSupported
                          ? 'border border-line2 bg-card text-fg hover:border-accent/50 hover:bg-card2'
                          : 'border border-line bg-card2 text-muted/70'
                    }`}
                    onClick={voice.toggle}
                    disabled={busy || remaining > 0}
                    aria-label={voice.listening ? 'Stop voice input' : 'Ask by voice'}
                    aria-pressed={voice.listening}
                    title={
                      voice.speechSupported
                        ? voice.listening
                          ? 'Stop voice input'
                          : 'Ask by voice (fills box for review)'
                        : 'Voice input unavailable in this browser'
                    }
                  >
                    <MicIcon listening={voice.listening} />
                  </button>
                  <button
                    type="submit"
                    className="btn-primary !min-w-[44px] shrink-0 rounded-xl !px-4"
                    disabled={busy || remaining > 0 || !question.trim()}
                  >
                    {busy ? '…' : 'Ask'}
                  </button>
                </div>
                <div className="flex items-center justify-between text-[11px] text-muted">
                  <span>
                    {remaining > 0
                      ? `Limit reached · retry in ${remaining}s`
                      : voice.listening
                        ? 'Listening… tap the mic to stop'
                        : 'Enter to send · Shift+Enter for new line'}
                  </span>
                  {turns.length > 0 && (
                    <button
                      type="button"
                      className="!min-h-[28px] text-[11px] font-medium text-muted hover:text-fg"
                      onClick={() => {
                        voice.stop();
                        voice.clearFeedback();
                        setTurns([]);
                        setLastPlayer(null);
                        lastPlayerRef.current = null;
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}

/* ----------------------------------------------------------- leaderboard */
function LeaderboardRail() {
  const { matchId, state } = useMatch();
  const { user } = useAuth();
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-[15px] font-bold text-fg">Leaderboard</h2>
        <Link to={`/leaderboard?match=${matchId}`} className="text-xs font-semibold text-accent hover:underline">
          View all
        </Link>
      </div>
      <div className="mt-2">
        {state.leaderboard === null ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <LeaderboardList entries={state.leaderboard.slice(0, 5)} currentUserId={user?.id} />
        )}
      </div>
    </div>
  );
}

function AdminSimulateButton({ offline }: { offline: boolean }) {
  const { matchId, refreshSnapshot } = useMatch();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  if (!user || user.role !== 'admin') return null;
  return (
    <button
      type="button"
      className="btn-ghost !min-h-[38px] !px-3 text-xs"
      disabled={busy || offline}
      onClick={async () => {
        setBusy(true);
        try {
          await apiClient.simulate(matchId);
          await refreshSnapshot();
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? '…' : 'Simulate ball'}
    </button>
  );
}

function MatchScreen() {
  const { matchId, state, status, error, lastUpdatedAt, retry } = useMatch();
  const snapshot = state.snapshot;
  const isDesktop = useIsDesktop();
  const [params, setParams] = useSearchParams();
  const [askOpen, setAskOpen] = useState(false);
  const tabListRef = useRef<HTMLDivElement>(null);
  const offline = status === 'offline';

  const rawTab = params.get('tab') as TabKey | null;
  const tabs = isDesktop ? ALL_TABS.filter((t) => DESKTOP_TABS.includes(t.key)) : ALL_TABS;
  const activeTab: TabKey = tabs.some((t) => t.key === rawTab) ? (rawTab as TabKey) : 'live';

  function selectTab(key: TabKey) {
    const next = new URLSearchParams(params);
    if (key === 'live') next.delete('tab');
    else next.set('tab', key);
    setParams(next, { replace: true });
  }

  function onTabKeyDown(e: React.KeyboardEvent, idx: number) {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    selectTab(tabs[nextIdx].key);
    tabListRef.current?.querySelector<HTMLButtonElement>(`#tab-${tabs[nextIdx].key}`)?.focus();
  }

  return (
    <div className="min-h-[100dvh] bg-bg">
      {/* Centered minimal header matching approved-mobile.png middle panel */}
      <header className="sticky top-0 z-30 border-b border-line/70 bg-bg/95 backdrop-blur-sm">
        <div className="mx-auto grid h-14 max-w-[1200px] grid-cols-[44px_1fr_auto] items-center gap-2 px-3 sm:px-5">
          <Link
            to="/"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-fg hover:bg-card2"
            aria-label="Back to home"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
              <path d="M19 12H5M11 6l-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </Link>
          <h1 className="text-center text-[17px] font-bold tracking-tight text-fg">Match centre</h1>
          <div className="flex items-center gap-2">
            <AdminSimulateButton offline={offline} />
            <ConnectionLabel status={status} lastUpdatedAt={lastUpdatedAt} />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1200px] px-4 pb-24 pt-2 sm:px-5 lg:pb-12 lg:pt-4">
        {error && !snapshot ? (
          <div className="mt-4">
            <ErrorState message={error} onRetry={retry} />
          </div>
        ) : !snapshot ? (
          <ScoreSkeleton />
        ) : (
          <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-8">
            <div className="min-w-0">
              <ScoreStrip snapshot={snapshot} />

              {/* Slim underlined tabs matching approved-mobile.png middle panel */}
              <div
                ref={tabListRef}
                role="tablist"
                aria-label="Match sections"
                className="sticky top-14 z-20 mt-2 flex border-b border-line bg-bg/95 backdrop-blur-sm"
              >
                {tabs.map((tab, idx) => {
                  const isActive = activeTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      id={`tab-${tab.key}`}
                      tabIndex={isActive ? 0 : -1}
                      aria-selected={isActive}
                      aria-controls={`panel-${tab.key}`}
                      className={`tab-btn ${isActive ? 'font-semibold text-accent' : 'text-muted hover:text-fg'}`}
                      onClick={() => selectTab(tab.key)}
                      onKeyDown={(e) => onTabKeyDown(e, idx)}
                    >
                      {tab.label}
                      {isActive && (
                        <span className="absolute inset-x-2 bottom-[-1px] h-[2px] rounded-full bg-accent" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div id={`panel-${activeTab}`} role="tabpanel" aria-labelledby={`tab-${activeTab}`} className="pt-2">
                {activeTab === 'live' && <LivePanel onAsk={() => setAskOpen(true)} offline={offline} />}
                {activeTab === 'scorecard' && <ScorecardPanel />}
                {activeTab === 'commentary' && <CommentaryPanel />}
                {!isDesktop && activeTab === 'predict' && <PredictPanel offline={offline} />}
                {!isDesktop && activeTab === 'chat' && <ChatPanel offline={offline} />}
              </div>
            </div>

            {isDesktop && (
              <aside className="space-y-4 pt-2" aria-label="Predictions, leaderboard and chat">
                <PredictPanel offline={offline} />
                <LeaderboardRail />
                <ChatPanel compact offline={offline} />
              </aside>
            )}
          </div>
        )}
      </main>

      <AskSheet open={askOpen} onClose={() => setAskOpen(false)} offline={offline} />
      <BottomNav />
    </div>
  );
}

export default function MatchPage() {
  const { matchId } = useParams<{ matchId: string }>();
  if (!matchId) {
    return (
      <div className="min-h-[100dvh] bg-bg p-6">
        <ErrorState message="Match not found." />
      </div>
    );
  }
  return (
    <MatchProvider matchId={matchId}>
      <MatchScreen />
    </MatchProvider>
  );
}
