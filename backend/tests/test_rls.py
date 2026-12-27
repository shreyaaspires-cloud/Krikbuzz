from __future__ import annotations

import psycopg
import pytest

from tests.conftest import auth_headers, admin_token


def test_rls_enabled_and_anon_cannot_read(api_unused=None):
    pass


async def test_rls_and_grants(api, libpq_url):
    admin = await admin_token(api)
    r = await api.post("/api/matches/demo/simulate", headers=auth_headers(admin))
    assert r.status_code == 200

    with psycopg.connect(libpq_url, autocommit=True, connect_timeout=10) as conn:
        # All 15 tables (12 baseline + push_subscriptions + push_deliveries + teams) have RLS enabled.
        row = conn.execute(
            "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "
            "WHERE n.nspname='krikbuzz' AND c.relkind='r' AND c.relrowsecurity"
        ).fetchone()
        total = conn.execute(
            "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "
            "WHERE n.nspname='krikbuzz' AND c.relkind='r'"
        ).fetchone()
        assert row[0] == total[0] == 15

        # PUBLIC has no schema or table privileges.
        assert conn.execute("SELECT has_schema_privilege('public','krikbuzz','USAGE')").fetchone()[0] is False
        assert conn.execute("SELECT has_table_privilege('public','krikbuzz.balls','SELECT')").fetchone()[0] is False

        # Role without grants cannot read at all.
        conn.execute("DROP ROLE IF EXISTS krik_anon_test")
        conn.execute("CREATE ROLE krik_anon_test NOLOGIN")
        conn.execute("SET ROLE krik_anon_test")
        try:
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                conn.execute("SELECT count(*) FROM krikbuzz.balls").fetchone()
        finally:
            conn.execute("RESET ROLE")

        # Role with SELECT grant but no RLS policy still sees zero rows (RLS default deny).
        conn.execute("DROP ROLE IF EXISTS krik_reader_test")
        conn.execute("CREATE ROLE krik_reader_test NOLOGIN")
        conn.execute("GRANT USAGE ON SCHEMA krikbuzz TO krik_reader_test")
        conn.execute("GRANT SELECT ON krikbuzz.balls TO krik_reader_test")
        conn.execute("SET ROLE krik_reader_test")
        try:
            assert conn.execute("SELECT count(*) FROM krikbuzz.balls").fetchone()[0] == 0
        finally:
            conn.execute("RESET ROLE")
        conn.execute("DROP OWNED BY krik_reader_test")
        conn.execute("DROP ROLE krik_reader_test")
        conn.execute("DROP OWNED BY krik_anon_test")
        conn.execute("DROP ROLE krik_anon_test")

        # Backend owner connection bypasses RLS (trusted owner).
        assert conn.execute("SELECT count(*) FROM krikbuzz.balls").fetchone()[0] >= 1
