import os

from sqlalchemy import Engine as SAEngine
from sqlalchemy import create_engine

DEFAULT_DATABASE_URL = "postgresql+psycopg://destila:destila@db:5432/destila"


def get_database_url() -> str:
    return os.environ.get("DATABASE_URL", DEFAULT_DATABASE_URL)


def get_engine(url: str | None = None) -> SAEngine:
    return create_engine(url or get_database_url())
