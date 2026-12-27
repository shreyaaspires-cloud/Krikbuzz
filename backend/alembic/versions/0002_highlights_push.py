"""Forward-only: archive indexes, Web Push tables.

Revision ID: 0002
Revises: 0001
"""
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

UPGRADE_SQL = """
CREATE INDEX IF NOT EXISTS cycles_archive
  ON krikbuzz.cycles(match_id, status, ended_at DESC, cycle_id DESC);
CREATE INDEX IF NOT EXISTS innings_by_cycle
  ON krikbuzz.innings(match_id, cycle_id, innings);
CREATE INDEX IF NOT EXISTS summaries_by_cycle
  ON krikbuzz.innings_summaries(match_id, cycle_id, innings);

CREATE TABLE IF NOT EXISTS krikbuzz.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES krikbuzz.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL,
  p256dh text NOT NULL,
  auth text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, endpoint)
);

CREATE TABLE IF NOT EXISTS krikbuzz.push_deliveries (
  subscription_id uuid NOT NULL REFERENCES krikbuzz.push_subscriptions(id) ON DELETE CASCADE,
  match_id text NOT NULL,
  seq bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (subscription_id, match_id, seq)
);

ALTER TABLE krikbuzz.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE krikbuzz.push_deliveries ENABLE ROW LEVEL SECURITY;
"""

DOWNGRADE_SQL = """
DROP TABLE IF EXISTS krikbuzz.push_deliveries;
DROP TABLE IF EXISTS krikbuzz.push_subscriptions;
DROP INDEX IF EXISTS krikbuzz.cycles_archive;
DROP INDEX IF EXISTS krikbuzz.innings_by_cycle;
DROP INDEX IF EXISTS krikbuzz.summaries_by_cycle;
"""


def upgrade() -> None:
    op.get_bind().exec_driver_sql(UPGRADE_SQL)


def downgrade() -> None:
    # Forward-only in production; downgrade exists only for disposable test databases.
    op.get_bind().exec_driver_sql(DOWNGRADE_SQL)
