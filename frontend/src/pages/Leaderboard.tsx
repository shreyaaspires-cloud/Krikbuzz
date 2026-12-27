import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiClient } from '../api';
import { useAuth } from '../auth';
import { Avatar, ErrorState, LeaderboardList, PageShell, Sheet, Skeleton } from '../components';
import type { LeaderEntry, MatchSummary, PublicProfile } from '../types';
import { predictionStateInfo } from '../utils';

export default function LeaderboardPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const matchId = params.get('match') || 'demo';
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [mode, setMode] = useState<'live' | 'demo'>('live');
  const [entries, setEntries] = useState<(LeaderEntry & { is_demo?: boolean; initials?: string })[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedProfile, setSelectedProfile] = useState<PublicProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  useEffect(() => {
    apiClient
      .matches()
      .then((res) => setMatches(res.matches))
      .catch(() => undefined);
  }, []);

  const load = useCallback(async () => {
    try {
      if (mode === 'demo') {
        const res = await apiClient.demoLeaderboard(matchId);
        setEntries(
          res.leaderboard.map((r) => ({
            rank: r.rank ?? 0,
            user_id: r.user_id,
            name: r.name,
            points: r.points,
            is_demo: true,
            initials: r.initials,
          })),
        );
      } else {
        const res = await apiClient.leaderboard(matchId);
        setEntries(res.leaderboard);
      }
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Could not load the leaderboard.');
    }
  }, [matchId, mode]);

  useEffect(() => {
    setEntries(null);
    void load();
  }, [load]);

  async function openProfile(userId: string) {
    setProfileLoading(true);
    try {
      const p = await apiClient.publicProfile(matchId, userId);
      setSelectedProfile(p);
    } catch {
      setSelectedProfile(null);
    } finally {
      setProfileLoading(false);
    }
  }

  return (
    <PageShell>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="editorial-title text-[32px] text-fg">Leaderboard</h1>
          <p className="mt-1 text-xs text-muted">
            {mode === 'live'
              ? 'Official standings from settled real predictions · Free points only'
              : 'Demo standings preview · 12 fictional sample profiles'}
          </p>
        </div>

        {/* Toggle between official real standings and visibly labelled Demo standings */}
        <div className="inline-flex rounded-full border border-line bg-card2 p-0.5" role="group" aria-label="Leaderboard source">
          <button
            type="button"
            className={`!min-h-[34px] rounded-full px-3 text-xs font-semibold transition-colors ${
              mode === 'live' ? 'bg-card text-fg shadow-card' : 'text-muted hover:text-fg'
            }`}
            onClick={() => setMode('live')}
          >
            Official
          </button>
          <button
            type="button"
            className={`!min-h-[34px] rounded-full px-3 text-xs font-semibold transition-colors ${
              mode === 'demo' ? 'bg-card text-fg shadow-card' : 'text-muted hover:text-fg'
            }`}
            onClick={() => setMode('demo')}
          >
            Demo standings
          </button>
        </div>
      </div>

      {/* Fixture selector */}
      {matches.length > 1 && (
        <div className="mb-4 flex gap-1.5 overflow-x-auto pb-1 no-scrollbar" role="group" aria-label="Select match">
          {matches.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setParams(m.id === 'demo' ? {} : { match: m.id }, { replace: true })}
              className={`!min-h-[36px] shrink-0 whitespace-nowrap rounded-full border px-3 text-xs font-medium transition-colors ${
                matchId === m.id
                  ? 'border-accent bg-sage text-accent'
                  : 'border-line bg-card text-muted hover:text-fg'
              }`}
            >
              {m.team_a.split(' ')[0]} vs {m.team_b.split(' ')[0]}
            </button>
          ))}
        </div>
      )}

      {mode === 'demo' && (
        <div className="mb-3 rounded-xl border border-sage2 bg-sage/60 px-3.5 py-2.5 text-xs text-accent">
          <strong>Sample preview:</strong> These 12 Demo profiles are fictional and isolated from real rankings, accounts, chat, and online presence.
        </div>
      )}

      {error && !entries && <ErrorState message={error} onRetry={() => void load()} />}

      {!entries && !error && (
        <div className="card space-y-2 p-4" role="status" aria-label="Loading leaderboard">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      )}

      {entries && (
        <div className="card px-4 py-1">
          <LeaderboardList
            entries={entries}
            currentUserId={mode === 'live' ? user?.id : undefined}
            onSelectEntry={(id) => void openProfile(id)}
          />
        </div>
      )}

      <div className="mt-4 flex items-center justify-between text-xs text-muted">
        <span>Tap any row to view public stats.</span>
        <Link to={`/match/${matchId}?tab=predict`} className="font-semibold text-accent hover:underline">
          Predict next over →
        </Link>
      </div>

      {/* Compact public profile sheet */}
      <Sheet
        open={Boolean(selectedProfile || profileLoading)}
        onClose={() => setSelectedProfile(null)}
        title={selectedProfile?.name || 'Public profile'}
        subtitle={selectedProfile?.is_demo ? 'Fictional Demo profile' : 'Public prediction stats'}
      >
        {profileLoading && !selectedProfile ? (
          <Skeleton className="h-32 w-full" />
        ) : selectedProfile ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <Avatar name={selectedProfile.name} size="lg" highlight />
              <div>
                <p className="text-lg font-bold text-fg">{selectedProfile.name}</p>
                {selectedProfile.is_demo && (
                  <span className="badge border-line2 bg-card2 text-muted">Demo</span>
                )}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-line bg-card2 p-3">
                <p className="text-[11px] text-muted">Points</p>
                <p className="mt-0.5 text-xl font-bold text-accent tnum">{selectedProfile.points}</p>
              </div>
              <div className="rounded-xl border border-line bg-card2 p-3">
                <p className="text-[11px] text-muted">Accuracy</p>
                <p className="mt-0.5 text-xl font-bold text-fg tnum">
                  {selectedProfile.predictions_scored > 0 ? `${selectedProfile.accuracy}%` : '—'}
                </p>
              </div>
              <div className="rounded-xl border border-line bg-card2 p-3">
                <p className="text-[11px] text-muted">Exact</p>
                <p className="mt-0.5 text-xl font-bold text-fg tnum">{selectedProfile.exact}</p>
              </div>
            </div>
            {selectedProfile.history && selectedProfile.history.length > 0 && (
              <div>
                <h3 className="section-label mb-1.5">Sample completed picks</h3>
                <ul className="divide-y divide-line">
                  {selectedProfile.history.slice(0, 6).map((h, i) => {
                    const info = predictionStateInfo({ status: h.status, points: h.points, over_state: h.status === 'void' ? 'void' : 'completed' });
                    return (
                      <li key={i} className="flex items-center justify-between py-2 text-xs">
                        <span className="text-fg tnum">
                          Match {h.cycle} · Inn {h.innings} · Ov {h.over} ({h.bucket.replace('-', '–')})
                        </span>
                        <span className={`badge ${info.className}`}>{info.short}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        ) : null}
      </Sheet>
    </PageShell>
  );
}
