"""
SQLAlchemy engine/session setup.

Reads DATABASE_URL from the environment (see .env.example). Phase 1 metro
launch uses Neon (serverless PostgreSQL) as the primary database, the same
provider as ProjectAsha/asha-ui (see its prisma/schema.prisma and
docs/PROJECT_STATE.md) — a standard Postgres wire-protocol connection
string, so no Neon-specific SDK is required, just `sslmode=require`. The
original Phase 1 local-MVP plan used SQLite and that still works unchanged;
only the URL scheme differs.
"""

import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine, make_url
from sqlalchemy.orm import Session, sessionmaker

BACKEND_ROOT = Path(__file__).resolve().parents[3]


def get_database_url(env_var: str = "DATABASE_URL") -> str:
    load_dotenv(BACKEND_ROOT / ".env")
    database_url = os.environ.get(env_var)
    if not database_url:
        raise RuntimeError(
            f"{env_var} is not set. Add the dedicated Neon connection string "
            "to backend/.env or pass --database-url."
        )
    return _use_psycopg_driver(database_url)


def _use_psycopg_driver(database_url: str) -> str:
    url = make_url(database_url)
    if url.drivername in {"postgres", "postgresql"}:
        url = url.set(drivername="postgresql+psycopg")
        return url.render_as_string(hide_password=False)
    return database_url


def create_db_engine(
    database_url: str | None = None,
    *,
    env_var: str = "DATABASE_URL",
) -> Engine:
    """Create a SQLAlchemy engine using the specified, role-scoped URL."""
    resolved_url = _use_psycopg_driver(database_url) if database_url else get_database_url(env_var)
    url = make_url(resolved_url)
    if url.drivername.startswith("postgresql"):
        sslmode = url.query.get("sslmode")
        if sslmode not in {"require", "verify-ca", "verify-full"}:
            raise RuntimeError(
                "Neon PostgreSQL URLs must set sslmode=require (or a stricter SSL mode)."
            )
        return create_engine(
            resolved_url,
            pool_pre_ping=True,
            connect_args={"connect_timeout": 10},
        )
    return create_engine(resolved_url, pool_pre_ping=True)


def create_session_factory(engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(bind=engine, expire_on_commit=False)
