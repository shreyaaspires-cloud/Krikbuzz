"""Start a local PostgreSQL server for development (disposable, no Docker needed).

Usage: python scripts/local_pg.py
Keeps running until interrupted. Creates database `krikbuzz` if missing, writes
`.local_pg_url` and updates DATABASE_URL in `.env` so other tools can connect.
"""
import re
import time
from pathlib import Path

import pgserver

ROOT = Path(__file__).resolve().parent.parent
PGDATA = ROOT / ".pgdata"


def main() -> None:
    PGDATA.mkdir(exist_ok=True)
    srv = pgserver.get_server(str(PGDATA), cleanup_mode="stop")
    try:
        srv.psql("CREATE DATABASE krikbuzz")
    except Exception:
        pass
    uri = srv.get_uri("krikbuzz")
    db_url = uri.replace("postgresql://", "postgresql+psycopg://", 1)
    (ROOT / ".local_pg_url").write_text(db_url, encoding="utf-8")
    env_path = ROOT / ".env"
    env_text = env_path.read_text(encoding="utf-8") if env_path.exists() else ""
    if re.search(r"^DATABASE_URL=", env_text, flags=re.M):
        env_text = re.sub(r"^DATABASE_URL=.*$", f"DATABASE_URL={db_url}", env_text, flags=re.M)
    else:
        env_text += ("" if env_text.endswith("\n") or not env_text else "\n") + f"DATABASE_URL={db_url}\n"
    env_path.write_text(env_text, encoding="utf-8")
    print(f"PG ready: {uri}", flush=True)
    print(f"DATABASE_URL={db_url}", flush=True)
    try:
        while True:
            time.sleep(3600)
    finally:
        srv.cleanup()


if __name__ == "__main__":
    main()
