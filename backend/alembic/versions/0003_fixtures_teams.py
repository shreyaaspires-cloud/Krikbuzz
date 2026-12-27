"""Forward-only: data-driven teams, fixtures registry, and 3 new simulated live matches.

Revision ID: 0003
Revises: 0002
"""
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

UPGRADE_SQL = """
SET LOCAL search_path TO krikbuzz, public;

-- Create teams registry table
CREATE TABLE IF NOT EXISTS krikbuzz.teams (
  id text PRIMARY KEY,
  name text NOT NULL,
  short_code text NOT NULL,
  color_hex text NOT NULL
);
ALTER TABLE krikbuzz.teams ENABLE ROW LEVEL SECURITY;

INSERT INTO krikbuzz.teams (id, name, short_code, color_hex) VALUES
  ('blue', 'Mumbai Blues', 'MB', '#1D56B8'),
  ('gold', 'Coastal Gold', 'CG', '#E0B422'),
  ('pune', 'Pune Falcons', 'PF', '#0F5C46'),
  ('delhi', 'Delhi Royals', 'DR', '#6E3B9E'),
  ('chennai', 'Chennai Waves', 'CW', '#D97706'),
  ('kolkata', 'Kolkata Knights', 'KK', '#4C1D95'),
  ('bengaluru', 'Bengaluru Strikers', 'BS', '#B91C1C'),
  ('hyderabad', 'Hyderabad Comets', 'HC', '#C2410C')
ON CONFLICT (id) DO NOTHING;

-- Relax hardcoded ('blue','gold') CHECK constraints safely to reference krikbuzz.teams
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT conrelid::regclass::text AS tbl, conname
    FROM pg_constraint
    WHERE connamespace = 'krikbuzz'::regnamespace
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%%blue%%'
      AND pg_get_constraintdef(oid) ILIKE '%%gold%%'
  LOOP
    EXECUTE format('ALTER TABLE %%s DROP CONSTRAINT %%I', r.tbl, r.conname);
  END LOOP;
END $$;

-- Add fixture metadata columns on matches (nullable defaults backfilled for demo)
ALTER TABLE krikbuzz.matches
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS team_a_id text REFERENCES krikbuzz.teams(id),
  ADD COLUMN IF NOT EXISTS team_b_id text REFERENCES krikbuzz.teams(id),
  ADD COLUMN IF NOT EXISTS format_label text NOT NULL DEFAULT 'Simulated T20';

UPDATE krikbuzz.matches
SET title = COALESCE(title, 'Mumbai Blues vs Coastal Gold'),
    team_a_id = COALESCE(team_a_id, 'blue'),
    team_b_id = COALESCE(team_b_id, 'gold'),
    format_label = COALESCE(format_label, 'Simulated T20')
WHERE id = 'demo';

-- Seed foreign keys on cycles/players/innings to teams
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_players_team') THEN
    ALTER TABLE krikbuzz.players ADD CONSTRAINT fk_players_team FOREIGN KEY (team_id) REFERENCES krikbuzz.teams(id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_cycles_team_first') THEN
    ALTER TABLE krikbuzz.cycles ADD CONSTRAINT fk_cycles_team_first FOREIGN KEY (team_first) REFERENCES krikbuzz.teams(id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_cycles_team_second') THEN
    ALTER TABLE krikbuzz.cycles ADD CONSTRAINT fk_cycles_team_second FOREIGN KEY (team_second) REFERENCES krikbuzz.teams(id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_innings_batting_team') THEN
    ALTER TABLE krikbuzz.innings ADD CONSTRAINT fk_innings_batting_team FOREIGN KEY (batting_team) REFERENCES krikbuzz.teams(id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_innings_bowling_team') THEN
    ALTER TABLE krikbuzz.innings ADD CONSTRAINT fk_innings_bowling_team FOREIGN KEY (bowling_team) REFERENCES krikbuzz.teams(id);
  END IF;
END $$;

-- Seed 66 new fictional players (11 per new team) idempotently
INSERT INTO krikbuzz.players (id, team_id, name, batting_order) VALUES
  ('pune-01', 'pune', 'Raghav Deshmukh', 1),
  ('pune-02', 'pune', 'Tanmay Sawant', 2),
  ('pune-03', 'pune', 'Soham Patwardhan', 3),
  ('pune-04', 'pune', 'Pranav Gokhale', 4),
  ('pune-05', 'pune', 'Advait Shinde', 5),
  ('pune-06', 'pune', 'Chinmay Jadhav', 6),
  ('pune-07', 'pune', 'Atharva Pawar', 7),
  ('pune-08', 'pune', 'Kedar More', 8),
  ('pune-09', 'pune', 'Sanket Bhosale', 9),
  ('pune-10', 'pune', 'Mayank Kulkarni', 10),
  ('pune-11', 'pune', 'Tejas Chavan', 11),

  ('delhi-01', 'delhi', 'Vikram Khanna', 1),
  ('delhi-02', 'delhi', 'Arnav Malhotra', 2),
  ('delhi-03', 'delhi', 'Rishabh Bansal', 3),
  ('delhi-04', 'delhi', 'Yuvraj Bhatia', 4),
  ('delhi-05', 'delhi', 'Karan Tandon', 5),
  ('delhi-06', 'delhi', 'Naman Arora', 6),
  ('delhi-07', 'delhi', 'Dhruv Luthra', 7),
  ('delhi-08', 'delhi', 'Sahil Grover', 8),
  ('delhi-09', 'delhi', 'Aryan Chawla', 9),
  ('delhi-10', 'delhi', 'Harshil Puri', 10),
  ('delhi-11', 'delhi', 'Gaurav Saini', 11),

  ('chennai-01', 'chennai', 'Karthik Raman', 1),
  ('chennai-02', 'chennai', 'Surya Subramanian', 2),
  ('chennai-03', 'chennai', 'Pradeep Natarajan', 3),
  ('chennai-04', 'chennai', 'Arvind Krishnan', 4),
  ('chennai-05', 'chennai', 'Ashwin Balaji', 5),
  ('chennai-06', 'chennai', 'Viknesh Menon', 6),
  ('chennai-07', 'chennai', 'Nitin Venkat', 7),
  ('chennai-08', 'chennai', 'Rakesh Sundaram', 8),
  ('chennai-09', 'chennai', 'Manoj Raghavan', 9),
  ('chennai-10', 'chennai', 'Deepak Narayanan', 10),
  ('chennai-11', 'chennai', 'Siddharth Iyer', 11),

  ('kolkata-01', 'kolkata', 'Sourav Chatterjee', 1),
  ('kolkata-02', 'kolkata', 'Anirban Banerjee', 2),
  ('kolkata-03', 'kolkata', 'Subham Mukherjee', 3),
  ('kolkata-04', 'kolkata', 'Ritwik Ghosh', 4),
  ('kolkata-05', 'kolkata', 'Debjit Sarkar', 5),
  ('kolkata-06', 'kolkata', 'Arka Bhattacharya', 6),
  ('kolkata-07', 'kolkata', 'Sayan Dasgupta', 7),
  ('kolkata-08', 'kolkata', 'Prosenjit Roy', 8),
  ('kolkata-09', 'kolkata', 'Tuhin Mitra', 9),
  ('kolkata-10', 'kolkata', 'Koushik Bose', 10),
  ('kolkata-11', 'kolkata', 'Indranil Sen', 11),

  ('bengaluru-01', 'bengaluru', 'Darshan Gowda', 1),
  ('bengaluru-02', 'bengaluru', 'Nihal Hegde', 2),
  ('bengaluru-03', 'bengaluru', 'Chetan Shetty', 3),
  ('bengaluru-04', 'bengaluru', 'Akhil Rao', 4),
  ('bengaluru-05', 'bengaluru', 'Varun Kamath', 5),
  ('bengaluru-06', 'bengaluru', 'Pavan Naik', 6),
  ('bengaluru-07', 'bengaluru', 'Shreyas Bhat', 7),
  ('bengaluru-08', 'bengaluru', 'Rohan Alva', 8),
  ('bengaluru-09', 'bengaluru', 'Suhas Pai', 9),
  ('bengaluru-10', 'bengaluru', 'Vinay Kulkarni', 10),
  ('bengaluru-11', 'bengaluru', 'Kiran Acharya', 11),

  ('hyderabad-01', 'hyderabad', 'Sai Reddy', 1),
  ('hyderabad-02', 'hyderabad', 'Tarun Varma', 2),
  ('hyderabad-03', 'hyderabad', 'Abhishek Raju', 3),
  ('hyderabad-04', 'hyderabad', 'Naveen Goud', 4),
  ('hyderabad-05', 'hyderabad', 'Sandeep Naidu', 5),
  ('hyderabad-06', 'hyderabad', 'Prashanth Rao', 6),
  ('hyderabad-07', 'hyderabad', 'Kishore Sharma', 7),
  ('hyderabad-08', 'hyderabad', 'Harsha Teja', 8),
  ('hyderabad-09', 'hyderabad', 'Charan Prasad', 9),
  ('hyderabad-10', 'hyderabad', 'Pramod Kumar', 10),
  ('hyderabad-11', 'hyderabad', 'Vamsi Krishna', 11)
ON CONFLICT (id) DO NOTHING;

-- Seed 3 additional independent live fixtures idempotently
INSERT INTO krikbuzz.matches (id, status, current_cycle, current_innings, last_seq, title, team_a_id, team_b_id, format_label, snapshot)
VALUES
  ('pune-delhi', 'live', 1, 1, 0, 'Pune Falcons vs Delhi Royals', 'pune', 'delhi', 'Simulated T20',
   '{"score":{"runs":0,"wickets":0,"balls":0,"overs":"0.0","run_rate":0,"target":null},"extras":{"wides":0,"no_balls":0}}'::jsonb),
  ('chennai-kolkata', 'live', 1, 1, 0, 'Chennai Waves vs Kolkata Knights', 'chennai', 'kolkata', 'Simulated T20',
   '{"score":{"runs":0,"wickets":0,"balls":0,"overs":"0.0","run_rate":0,"target":null},"extras":{"wides":0,"no_balls":0}}'::jsonb),
  ('bengaluru-hyderabad', 'live', 1, 1, 0, 'Bengaluru Strikers vs Hyderabad Comets', 'bengaluru', 'hyderabad', 'Simulated T20',
   '{"score":{"runs":0,"wickets":0,"balls":0,"overs":"0.0","run_rate":0,"target":null},"extras":{"wides":0,"no_balls":0}}'::jsonb)
ON CONFLICT (id) DO NOTHING;

INSERT INTO krikbuzz.cycles (match_id, cycle_id, team_first, team_second) VALUES
  ('pune-delhi', 1, 'pune', 'delhi'),
  ('chennai-kolkata', 1, 'chennai', 'kolkata'),
  ('bengaluru-hyderabad', 1, 'bengaluru', 'hyderabad')
ON CONFLICT (match_id, cycle_id) DO NOTHING;

INSERT INTO krikbuzz.innings (match_id, cycle_id, innings, batting_team, bowling_team, striker_id, non_striker_id) VALUES
  ('pune-delhi', 1, 1, 'pune', 'delhi', 'pune-01', 'pune-02'),
  ('chennai-kolkata', 1, 1, 'chennai', 'kolkata', 'chennai-01', 'chennai-02'),
  ('bengaluru-hyderabad', 1, 1, 'bengaluru', 'hyderabad', 'bengaluru-01', 'bengaluru-02')
ON CONFLICT (match_id, cycle_id, innings) DO NOTHING;

INSERT INTO krikbuzz.overs (match_id, cycle_id, innings, over_no, state) VALUES
  ('pune-delhi', 1, 1, 1, 'open'),
  ('chennai-kolkata', 1, 1, 1, 'open'),
  ('bengaluru-hyderabad', 1, 1, 1, 'open')
ON CONFLICT (match_id, cycle_id, innings, over_no) DO NOTHING;
"""


def upgrade() -> None:
    op.get_bind().exec_driver_sql(UPGRADE_SQL)


def downgrade() -> None:
    # Forward-only in production; safe rollback for disposable test DBs removes seeded extra fixtures.
    op.get_bind().exec_driver_sql("""
        DELETE FROM krikbuzz.matches WHERE id IN ('pune-delhi', 'chennai-kolkata', 'bengaluru-hyderabad');
    """)
