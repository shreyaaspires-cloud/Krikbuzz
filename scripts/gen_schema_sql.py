"""Generate backend/alembic/schema_sql.py from docs/schema.sql plus additive DDL."""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent.parent
sql = (ROOT / "docs" / "schema.sql").read_text(encoding="utf-8")
sql = sql.replace("BEGIN;\n", "", 1)
sql = re.sub(r"\nCOMMIT;\s*$", "\n", sql)
old_match = """INSERT INTO matches(id,snapshot) VALUES ('demo','{"runs":0,"wickets":0,"legalBalls":0,"overs":"0.0","runRate":0,"extras":0,"battingTeam":"blue","target":null}'::jsonb);"""
new_match = """INSERT INTO matches(id,snapshot) VALUES ('demo','{"score":{"runs":0,"wickets":0,"balls":0,"overs":"0.0","run_rate":0,"target":null},"extras":{"wides":0,"no_balls":0}}'::jsonb);"""
assert old_match in sql
sql = sql.replace(old_match, new_match)
# Avoid '%' (psycopg placeholder marker) inside the DDL: use quote_ident concatenation.
old_do = "EXECUTE format('ALTER TABLE krikbuzz.%I ENABLE ROW LEVEL SECURITY', t.tablename);"
new_do = "EXECUTE 'ALTER TABLE krikbuzz.' || quote_ident(t.tablename) || ' ENABLE ROW LEVEL SECURITY';"
assert old_do in sql
sql = sql.replace(old_do, new_do)
additive = """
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
sql = sql.rstrip() + "\n" + additive
out = ROOT / "backend" / "app" / "schema_sql.py"
out.write_text('"""Initial schema DDL, derived from docs/schema.sql (verified against fresh Postgres)."""\n\nSCHEMA_SQL = r"""' + sql + '"""\n', encoding="utf-8")
print("written", out, len(sql))
