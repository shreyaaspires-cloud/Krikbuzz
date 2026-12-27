"""Initial Krikbuzz schema (docs/schema.sql) plus additive reliability columns.

Revision ID: 0001
Revises:
"""
from alembic import op

from app.schema_sql import SCHEMA_SQL

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.get_bind().exec_driver_sql(SCHEMA_SQL)


def downgrade() -> None:
    op.execute("DROP SCHEMA IF EXISTS krikbuzz CASCADE")
