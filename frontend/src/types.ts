export interface User {
  id: string;
  email: string;
  name: string;
  role: 'fan' | 'admin';
}

export interface Score {
  runs: number;
  wickets: number;
  balls: number;
  overs: string;
  run_rate: number;
  target: number | null;
}

export interface Ball {
  type: 'ball';
  seq: number;
  cycle: number;
  innings: number;
  over: number;
  ball: number;
  label: string;
  is_legal: boolean;
  batter: string;
  bowler: string;
  runs_bat: number;
  extras: number;
  runs: number;
  extra_type: 'wide' | 'no_ball' | null;
  wicket: boolean;
  wicket_type: string | null;
  commentary: string;
  commentary_status: 'pending' | 'ai' | 'fallback';
  score: Score;
  created_at: string;
  batter_id?: string;
  bowler_id?: string;
  dismissed_batter_id?: string | null;
  batting_team?: string;
  bowling_team?: string;
  free_hit?: boolean;
  published_at?: string;
}

export interface BatterInfo {
  id: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strike_rate: number;
}

export interface BowlerInfo {
  id: string;
  name: string;
  overs: string;
  legal_balls: number;
  runs: number;
  wickets: number;
  economy: number;
}

export interface PredictionTarget {
  innings: number;
  over: number;
}

export interface Snapshot {
  id: string;
  title: string;
  team_a: string;
  team_b: string;
  team_a_id?: string;
  team_b_id?: string;
  format_label?: string;
  status: string;
  score: Score;
  last_seq: number;
  cycle: number;
  innings: number;
  predictionTarget: PredictionTarget | null;
  batting_team: string;
  bowling_team: string;
  batting_team_name: string;
  bowling_team_name: string;
  target: number | null;
  runs_needed: number | null;
  balls_remaining: number | null;
  required_rate: number | null;
  extras: { wides: number; no_balls: number; total: number };
  striker: BatterInfo;
  non_striker: BatterInfo;
  bowler: BowlerInfo | null;
  current_over: number;
  this_over: Ball[];
  free_hit: boolean;
  last_result: string | null;
  last_result_cycle: number | null;
}

export interface MatchSummary {
  id: string;
  title: string;
  team_a: string;
  team_b: string;
  team_a_id?: string;
  team_b_id?: string;
  format_label?: string;
  status: string;
  score: Score;
  last_seq: number;
  cycle: number;
  innings: number;
  batting_team?: string;
  batting_team_name?: string;
  bowling_team_name?: string;
  required_rate?: number | null;
  runs_needed?: number | null;
  balls_remaining?: number | null;
  predictionTarget: PredictionTarget | null;
  this_over?: Ball[];
  last_result?: string | null;
  last_result_cycle?: number | null;
}

export interface PublicProfile {
  user_id: string;
  name: string;
  initials: string;
  rank?: number;
  points: number;
  predictions_total: number;
  predictions_scored: number;
  predictions_void: number;
  exact: number;
  correct: number;
  accuracy: number;
  is_demo: boolean;
  match_id: string;
  history?: Array<{
    cycle: number;
    innings: number;
    over: number;
    bucket: Bucket;
    over_runs: number | null;
    status: 'pending' | 'scored' | 'void';
    points: number | null;
  }>;
}

export interface DemoLeaderboardResponse {
  demo: true;
  label: string;
  leaderboard: PublicProfile[];
  entries: PublicProfile[];
}

export interface ChatMessage {
  id: string;
  name: string;
  text: string;
  at: string;
  user_id?: string;
}

export interface LeaderEntry {
  rank: number;
  user_id: string;
  name: string;
  points: number;
}

export type Bucket = '0-5' | '6-10' | '11+';

export interface Prediction {
  id: string;
  match_id: string;
  user_id?: string;
  cycle: number;
  innings: number;
  over: number;
  bucket: Bucket;
  status: 'pending' | 'scored' | 'void';
  points: number | null;
  over_runs: number | null;
  over_state?: string | null;
  created_at: string;
  settled_at: string | null;
}

export interface ScorecardBatter {
  id: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strike_rate: number;
  how_out: string;
  out: boolean;
}

export interface ScorecardBowler {
  id: string;
  name: string;
  overs: string;
  balls: number;
  runs: number;
  wickets: number;
  economy: number;
}

export interface Scorecard {
  match_id: string;
  cycle: number;
  innings: number;
  batting_team: string;
  batting_team_name: string;
  bowling_team: string;
  batting: ScorecardBatter[];
  yet_to_bat: { id: string; name: string }[];
  bowling: ScorecardBowler[];
  extras: { wides: number; no_balls: number; total: number };
  total: {
    runs: number;
    wickets: number;
    balls: number;
    overs: string;
    run_rate: number;
    target: number | null;
    required_rate: number | null;
    batter_runs: number;
    extras_total: number;
    adds_up: boolean;
  };
  status: string;
}

export interface Highlight {
  kind: string;
  text: string;
}

export interface InningsSummary {
  cycle: number;
  innings: number;
  highlights: Highlight[];
  runs?: number;
  wickets?: number;
  overs?: string;
  batting_team_name?: string;
  phrased_by?: 'ai' | 'facts' | 'fallback' | string;
}

export interface HighlightInnings {
  innings: number;
  batting_team: string;
  batting_team_name: string;
  bowling_team?: string;
  bowling_team_name?: string;
  runs: number;
  wickets: number;
  overs: string;
  target: number | null;
}

export interface HighlightItem {
  cycle: number;
  completed_at: string | null;
  teams: string[];
  team_codes: string[];
  innings: HighlightInnings[];
  result: string;
  headline: string;
  summary_available: boolean;
}

export interface HighlightList {
  items: HighlightItem[];
  next_cursor: number | null;
}

export interface RecapMoment {
  kind: string;
  text: string;
  innings: number;
  team_name: string;
  over: number | null;
  seq: number | null;
  detail: string[];
}

export interface OverChartPoint {
  innings: number;
  over: number;
  runs: number;
  wickets: number;
}

export interface HighlightRecap {
  available: true;
  match_id: string;
  cycle: number;
  completed_at: string | null;
  teams: string[];
  team_codes: string[];
  result: string;
  headline: string;
  innings: HighlightInnings[];
  top_batter: {
    id: string;
    name: string;
    runs: number;
    balls: number;
    fours: number;
    sixes: number;
    strike_rate: number;
  } | null;
  best_bowling: {
    id: string;
    name: string;
    wickets: number;
    runs: number;
    overs: string;
    balls: number;
    economy: number;
  } | null;
  moments: RecapMoment[];
  over_chart: OverChartPoint[];
  over_chart_text: string[];
  summaries: { innings: number; highlights: Highlight[]; phrased_by: string }[];
}

export interface ProfileStats {
  points: number;
  predictions_total: number;
  predictions_scored: number;
  predictions_void: number;
  predictions_pending: number;
  exact: number;
  correct: number;
  accuracy: number;
}

export interface ProfileResponse {
  user: User;
  stats: ProfileStats;
  history: Prediction[];
}
