import { describe, expect, it } from 'vitest';
import { applyBallToSnapshot, initialLiveState, liveReducer, mergeSnapshot, reduceBall } from './realtime';
import type { Ball, Snapshot } from './types';

function ball(over: number, num: number, partial: Partial<Ball> = {}): Ball {
  return {
    type: 'ball',
    seq: partial.seq ?? 1,
    cycle: 1,
    innings: 1,
    over,
    ball: num,
    label: `${over - 1}.${num}`,
    is_legal: true,
    batter: 'Aarav Mehta',
    bowler: 'Kunal Verma',
    runs_bat: 1,
    extras: 0,
    runs: 1,
    extra_type: null,
    wicket: false,
    wicket_type: null,
    commentary: 'A single.',
    commentary_status: 'fallback',
    score: { runs: 1, wickets: 0, balls: 1, overs: '0.1', run_rate: 6, target: null },
    created_at: new Date().toISOString(),
    batter_id: 'blue-1',
    bowler_id: 'gold-1',
    free_hit: false,
    ...partial,
  };
}

function snapshot(partial: Partial<Snapshot> = {}): Snapshot {
  return {
    id: 'demo',
    title: 'Mumbai Blues vs Coastal Gold',
    team_a: 'Mumbai Blues',
    team_b: 'Coastal Gold',
    status: 'live',
    score: { runs: 0, wickets: 0, balls: 0, overs: '0.0', run_rate: 0, target: null },
    last_seq: 0,
    cycle: 1,
    innings: 1,
    predictionTarget: { innings: 1, over: 1 },
    batting_team: 'blue',
    bowling_team: 'gold',
    batting_team_name: 'Mumbai Blues',
    bowling_team_name: 'Coastal Gold',
    target: null,
    runs_needed: null,
    balls_remaining: null,
    required_rate: null,
    extras: { wides: 0, no_balls: 0, total: 0 },
    striker: { id: 'blue-1', name: 'Aarav Mehta', runs: 0, balls: 0, fours: 0, sixes: 0, strike_rate: 0 },
    non_striker: { id: 'blue-2', name: 'Vikram Singh', runs: 0, balls: 0, fours: 0, sixes: 0, strike_rate: 0 },
    bowler: { id: 'gold-1', name: 'Kunal Verma', overs: '0.0', legal_balls: 0, runs: 0, wickets: 0, economy: 0 },
    current_over: 1,
    this_over: [],
    free_hit: false,
    last_result: null,
    last_result_cycle: null,
    ...partial,
  };
}

describe('reduceBall', () => {
  it('accepts the next seq and rejects duplicates', () => {
    const state = { ...initialLiveState, snapshot: snapshot(), lastSeq: 0, loaded: true };
    const first = reduceBall(state, ball(1, 1, { seq: 1 }));
    expect(first.status).toBe('ok');
    expect(first.state.lastSeq).toBe(1);
    const dup = reduceBall(first.state, ball(1, 1, { seq: 1 }));
    expect(dup.status).toBe('duplicate');
    expect(dup.state).toBe(first.state);
  });

  it('reports a gap without applying the ball', () => {
    const state = { ...initialLiveState, snapshot: snapshot(), lastSeq: 4, loaded: true };
    const result = reduceBall(state, ball(1, 6, { seq: 6 }));
    expect(result.status).toBe('gap');
    expect(result.state).toBe(state);
  });

  it('does not store the same ball twice', () => {
    const state = { ...initialLiveState, snapshot: snapshot(), balls: [ball(1, 1, { seq: 1 })], lastSeq: 1 };
    const next = reduceBall(state, ball(1, 2, { seq: 2 }));
    expect(next.state.balls.map((b) => b.seq)).toEqual([1, 2]);
  });
});

describe('applyBallToSnapshot', () => {
  it('adds runs and balls to the striker, rotates strike on odd runs', () => {
    const snap = snapshot();
    const next = applyBallToSnapshot(snap, ball(1, 1, { seq: 1, runs_bat: 1, score: { runs: 1, wickets: 0, balls: 1, overs: '0.1', run_rate: 6, target: null } }));
    expect(next.score.runs).toBe(1);
    expect(next.striker.id).toBe('blue-2');
    expect(next.non_striker.runs).toBe(1);
    expect(next.non_striker.balls).toBe(1);
    expect(next.this_over).toHaveLength(1);
  });

  it('does not count a wide as a legal ball or a ball faced', () => {
    const snap = snapshot();
    const next = applyBallToSnapshot(
      snap,
      ball(1, 0, {
        seq: 1,
        ball: 0,
        is_legal: false,
        extra_type: 'wide',
        runs_bat: 0,
        runs: 1,
        extras: 1,
        score: { runs: 1, wickets: 0, balls: 0, overs: '0.0', run_rate: 0, target: null },
      }),
    );
    expect(next.bowler?.legal_balls).toBe(0);
    expect(next.striker.balls).toBe(0);
    expect(next.striker.id).toBe('blue-1');
    expect(next.extras.wides).toBe(1);
    expect(next.bowler?.runs).toBe(1);
  });

  it('clears this_over and rotates strike at the end of an over', () => {
    const snap = snapshot({ current_over: 1, this_over: [] });
    const next = applyBallToSnapshot(snap, ball(1, 6, { seq: 6, runs_bat: 0, score: { runs: 10, wickets: 0, balls: 6, overs: '1.0', run_rate: 10, target: null } }));
    expect(next.current_over).toBe(2);
    expect(next.this_over).toEqual([]);
    expect(next.striker.id).toBe('blue-2');
  });

  it('ignores an out-of-order ball older than the snapshot', () => {
    const snap = snapshot({ last_seq: 10 });
    const next = applyBallToSnapshot(snap, ball(1, 1, { seq: 9 }));
    expect(next).toBe(snap);
  });
});

describe('mergeSnapshot', () => {
  it('keeps newer local live state over an older snapshot', () => {
    const local = applyBallToSnapshot(snapshot(), ball(1, 1, { seq: 5, score: { runs: 1, wickets: 0, balls: 1, overs: '0.1', run_rate: 6, target: null } }));
    const older = snapshot({ last_seq: 4 });
    const merged = mergeSnapshot(local, older, local.last_seq);
    expect(merged.last_seq).toBe(5);
    expect(merged.score.runs).toBe(1);
  });

  it('accepts a snapshot that is at least as new as local state', () => {
    const local = snapshot({ last_seq: 4 });
    const newer = snapshot({ last_seq: 8, score: { runs: 12, wickets: 0, balls: 8, overs: '1.2', run_rate: 9, target: null } });
    expect(mergeSnapshot(local, newer, 4)).toBe(newer);
    expect(mergeSnapshot(local, newer, 4).score.runs).toBe(12);
  });
});

describe('liveReducer', () => {
  it('dedupes chat by id, merges late user_id, and tracks presence', () => {
    let state = liveReducer(initialLiveState, { type: 'presence', count: 7 });
    expect(state.online).toBe(7);
    const wsMsg = { id: 'm1', name: 'Asha', text: 'Hello', at: new Date().toISOString() };
    state = liveReducer(state, { type: 'chat', message: wsMsg });
    state = liveReducer(state, { type: 'chat', message: { ...wsMsg, user_id: 'u-1' } });
    expect(state.chat).toHaveLength(1);
    expect(state.chat[0].user_id).toBe('u-1');
  });

  it('applies match_state updates to the snapshot target', () => {
    const state = liveReducer(
      { ...initialLiveState, snapshot: snapshot(), loaded: true },
      { type: 'match_state', cycle: 1, innings: 1, predictionTarget: { innings: 1, over: 2 } },
    );
    expect(state.snapshot?.predictionTarget).toEqual({ innings: 1, over: 2 });
  });

  it('updates commentary on the matching ball and snapshot chip only', () => {
    const b = ball(1, 1, { seq: 1, commentary: 'A single.' });
    let state = liveReducer(
      { ...initialLiveState, snapshot: snapshot(), balls: [b], lastSeq: 1, loaded: true },
      { type: 'commentary', seq: 1, text: 'AI line.', status: 'ai' },
    );
    expect(state.balls[0].commentary).toBe('AI line.');
    expect(state.balls[0].commentary_status).toBe('ai');
    state = liveReducer(state, { type: 'init', snapshot: snapshot(), balls: [], lastSeq: 0, chat: [], leaderboard: [], summaries: [], cached: true });
    expect(state.loaded).toBe(true);
    expect(state.balls).toEqual([]);
  });
});
