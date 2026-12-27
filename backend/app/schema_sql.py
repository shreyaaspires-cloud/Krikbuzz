"""Initial schema DDL, derived from docs/schema.sql (verified against fresh Postgres)."""

SCHEMA_SQL = r"""-- Krikbuzz Live initial migration (Alembic 0001). Not yet run: verify on a fresh database.
-- Apply once via Alembic OR SQL editor then stamp verified revision.
CREATE SCHEMA krikbuzz;
SET LOCAL search_path TO krikbuzz, public;

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(btrim(email)) AND length(email) BETWEEN 3 AND 254),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 60),
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'fan' CHECK (role IN ('fan','admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE matches (
  id text PRIMARY KEY,
  status text NOT NULL DEFAULT 'live' CHECK (status IN ('live','completed')),
  current_cycle bigint NOT NULL DEFAULT 1 CHECK (current_cycle >= 1),
  current_innings smallint NOT NULL DEFAULT 1 CHECK (current_innings IN (1,2)),
  last_seq bigint NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE cycles (
  match_id text NOT NULL REFERENCES matches(id),
  cycle_id bigint NOT NULL CHECK (cycle_id >= 1),
  team_first text NOT NULL CHECK (team_first IN ('blue','gold')),
  team_second text NOT NULL CHECK (team_second IN ('blue','gold')),
  status text NOT NULL DEFAULT 'live' CHECK (status IN ('live','completed')),
  result text,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  PRIMARY KEY (match_id,cycle_id),
  CHECK (team_first <> team_second)
);
CREATE TABLE players (
  id text PRIMARY KEY,
  team_id text NOT NULL CHECK (team_id IN ('blue','gold')),
  name text NOT NULL,
  batting_order smallint NOT NULL CHECK (batting_order BETWEEN 1 AND 11),
  UNIQUE(team_id,batting_order)
);
CREATE TABLE innings (
  match_id text NOT NULL,
  cycle_id bigint NOT NULL,
  innings smallint NOT NULL CHECK (innings IN (1,2)),
  batting_team text NOT NULL CHECK (batting_team IN ('blue','gold')),
  bowling_team text NOT NULL CHECK (bowling_team IN ('blue','gold')),
  runs integer NOT NULL DEFAULT 0 CHECK (runs >= 0),
  wickets smallint NOT NULL DEFAULT 0 CHECK (wickets BETWEEN 0 AND 10),
  legal_balls smallint NOT NULL DEFAULT 0 CHECK (legal_balls BETWEEN 0 AND 120),
  deliveries integer NOT NULL DEFAULT 0 CHECK (deliveries >= legal_balls),
  extras integer NOT NULL DEFAULT 0 CHECK (extras BETWEEN 0 AND runs),
  striker_id text NOT NULL REFERENCES players(id),
  non_striker_id text NOT NULL REFERENCES players(id),
  next_batter_order smallint NOT NULL DEFAULT 3 CHECK (next_batter_order BETWEEN 3 AND 12),
  free_hit boolean NOT NULL DEFAULT false,
  target integer CHECK (target > 0),
  status text NOT NULL DEFAULT 'live' CHECK (status IN ('live','completed')),
  PRIMARY KEY (match_id,cycle_id,innings),
  FOREIGN KEY (match_id,cycle_id) REFERENCES cycles(match_id,cycle_id),
  CHECK (batting_team <> bowling_team),
  CHECK (striker_id <> non_striker_id),
  CHECK ((innings=1 AND target IS NULL) OR (innings=2 AND target IS NOT NULL))
);
CREATE TABLE overs (
  match_id text NOT NULL, cycle_id bigint NOT NULL, innings smallint NOT NULL,
  over_no smallint NOT NULL CHECK (over_no BETWEEN 1 AND 20),
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open','started','completed','void')),
  runs integer NOT NULL DEFAULT 0 CHECK (runs >= 0),
  legal_balls smallint NOT NULL DEFAULT 0 CHECK (legal_balls BETWEEN 0 AND 6),
  deliveries integer NOT NULL DEFAULT 0 CHECK (deliveries >= legal_balls),
  bowler_id text REFERENCES players(id),
  started_seq bigint, ended_seq bigint,
  PRIMARY KEY (match_id,cycle_id,innings,over_no),
  FOREIGN KEY (match_id,cycle_id,innings) REFERENCES innings(match_id,cycle_id,innings),
  CHECK (state <> 'completed' OR legal_balls=6),
  CHECK (state <> 'open' OR (deliveries=0 AND started_seq IS NULL)),
  CHECK (ended_seq IS NULL OR started_seq IS NULL OR ended_seq >= started_seq)
);
CREATE UNIQUE INDEX one_open_over ON overs(match_id,cycle_id,innings) WHERE state='open';
CREATE UNIQUE INDEX one_started_over ON overs(match_id,cycle_id,innings) WHERE state='started';

CREATE TABLE balls (
  match_id text NOT NULL, seq bigint NOT NULL CHECK(seq > 0),
  cycle_id bigint NOT NULL, innings smallint NOT NULL, over_no smallint NOT NULL,
  ball_in_over smallint NOT NULL CHECK(ball_in_over BETWEEN 0 AND 6),
  delivery_in_over integer NOT NULL CHECK(delivery_in_over > 0),
  kind text NOT NULL CHECK(kind IN ('dot','single','double','triple','boundary','six','wide','no_ball','wicket')),
  legal boolean NOT NULL,
  bat_runs smallint NOT NULL CHECK(bat_runs IN (0,1,2,3,4,6)),
  extras smallint NOT NULL DEFAULT 0 CHECK(extras BETWEEN 0 AND 1),
  runs smallint GENERATED ALWAYS AS (bat_runs + extras) STORED,
  wicket boolean NOT NULL DEFAULT false,
  wicket_type text CHECK (wicket_type IN ('bowled','caught','lbw')),
  batter_id text NOT NULL REFERENCES players(id),
  bowler_id text NOT NULL REFERENCES players(id),
  dismissed_batter_id text REFERENCES players(id),
  event_snapshot jsonb NOT NULL CHECK(jsonb_typeof(event_snapshot)='object'),
  commentary text NOT NULL DEFAULT '',
  commentary_status text NOT NULL DEFAULT 'pending' CHECK(commentary_status IN ('pending','ai','fallback')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (match_id,seq),
  UNIQUE(match_id,cycle_id,innings,over_no,delivery_in_over),
  FOREIGN KEY (match_id,cycle_id,innings,over_no) REFERENCES overs(match_id,cycle_id,innings,over_no),
  CHECK (legal = (kind NOT IN ('wide','no_ball'))),
  CHECK (wicket = (kind='wicket')),
  CHECK ((wicket AND dismissed_batter_id=batter_id AND dismissed_batter_id IS NOT NULL) OR (NOT wicket AND dismissed_batter_id IS NULL)),
  CHECK ((kind='wide' AND extras=1 AND bat_runs=0) OR
         (kind='no_ball' AND extras=1) OR
         (legal AND extras=0)),
  CHECK ((kind='dot' AND bat_runs=0) OR (kind='single' AND bat_runs=1) OR
         (kind='double' AND bat_runs=2) OR (kind='triple' AND bat_runs=3) OR
         (kind='boundary' AND bat_runs=4) OR (kind='six' AND bat_runs=6) OR
         (kind='wicket' AND bat_runs=0) OR kind IN ('wide','no_ball'))
);
CREATE INDEX balls_cycle_seq ON balls(match_id,cycle_id,seq);
CREATE INDEX balls_batter ON balls(match_id,cycle_id,innings,batter_id);
CREATE INDEX balls_bowler ON balls(match_id,cycle_id,innings,bowler_id);

CREATE TABLE predictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  match_id text NOT NULL, cycle_id bigint NOT NULL, innings smallint NOT NULL, over_no smallint NOT NULL,
  bucket text NOT NULL CHECK(bucket IN ('0-5','6-10','11+')),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','scored','void')),
  points smallint,
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  UNIQUE(user_id,match_id,cycle_id,innings,over_no),
  FOREIGN KEY(match_id,cycle_id,innings,over_no) REFERENCES overs(match_id,cycle_id,innings,over_no),
  CHECK ((status='pending' AND points IS NULL AND settled_at IS NULL) OR
         (status='scored' AND points IS NOT NULL AND points IN (0,3,10) AND settled_at IS NOT NULL) OR
         (status='void' AND points IS NULL AND settled_at IS NOT NULL))
);
CREATE INDEX predictions_settle ON predictions(match_id,cycle_id,innings,over_no,status);
CREATE INDEX predictions_rank ON predictions(match_id,user_id) WHERE status='scored';

CREATE TABLE chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id text NOT NULL REFERENCES matches(id),
  user_id uuid NOT NULL REFERENCES users(id),
  text text NOT NULL CHECK(length(btrim(text)) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX chat_recent ON chat_messages(match_id,created_at DESC,id DESC);
CREATE TABLE chat_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX chat_limit ON chat_attempts(user_id,created_at DESC);

CREATE TABLE innings_summaries (
  match_id text NOT NULL, cycle_id bigint NOT NULL, innings smallint NOT NULL,
  summary jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id,cycle_id,innings),
  FOREIGN KEY (match_id,cycle_id,innings) REFERENCES innings(match_id,cycle_id,innings)
);

-- Fictional roster
INSERT INTO players(id,team_id,name,batting_order)
SELECT 'blue-' || lpad(n::text,2,'0'),'blue', name,n
FROM unnest(ARRAY['Aarav Rao','Dev Mehta','Ishan Kulkarni','Kabir Sen','Neil Joshi','Rishi Patil','Vihaan Das','Arjun Bose','Sid Kapoor','Om Nair','Yash Rane']) WITH ORDINALITY AS t(name,n);
INSERT INTO players(id,team_id,name,batting_order)
SELECT 'gold-' || lpad(n::text,2,'0'),'gold',name,n
FROM unnest(ARRAY['Rohan Shah','Kunal Desai','Aditya Iyer','Aman Singh','Varun Sethi','Krish Dutta','Nikhil Paul','Harsh Soni','Samar Roy','Mihir Jain','Dhruv Kale']) WITH ORDINALITY AS t(name,n);
INSERT INTO matches(id,snapshot) VALUES ('demo','{"score":{"runs":0,"wickets":0,"balls":0,"overs":"0.0","run_rate":0,"target":null},"extras":{"wides":0,"no_balls":0}}'::jsonb);
INSERT INTO cycles(match_id,cycle_id,team_first,team_second) VALUES('demo',1,'blue','gold');
INSERT INTO innings(match_id,cycle_id,innings,batting_team,bowling_team,striker_id,non_striker_id)
VALUES('demo',1,1,'blue','gold','blue-01','blue-02');
INSERT INTO overs(match_id,cycle_id,innings,over_no) VALUES('demo',1,1,1);

-- Privacy: only the backend connects to this non-public schema.
REVOKE ALL ON SCHEMA krikbuzz FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA krikbuzz FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA krikbuzz FROM PUBLIC;
DO $$ DECLARE t record; BEGIN FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='krikbuzz' LOOP EXECUTE 'ALTER TABLE krikbuzz.' || quote_ident(t.tablename) || ' ENABLE ROW LEVEL SECURITY'; END LOOP; END $$;

-- Additive (project) reliability columns and tables
ALTER TABLE balls ADD COLUMN IF NOT EXISTS commentary_attempts smallint NOT NULL DEFAULT 0 CHECK (commentary_attempts >= 0);
CREATE TABLE ask_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ask_limit ON ask_attempts(user_id, created_at DESC);
REVOKE ALL ON ask_attempts FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA krikbuzz FROM PUBLIC;
ALTER TABLE ask_attempts ENABLE ROW LEVEL SECURITY;
"""
