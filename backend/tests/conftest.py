import os
from pathlib import Path

from fastapi.testclient import TestClient
import pytest

from app.engine import Engine, backtest, load_csv
import app.main as app_main


@pytest.fixture(scope="session")
def d():
    data_dir = Path(os.environ.get("DATA_DIR", "../data"))
    if not (data_dir / "tables").is_dir():
        pytest.skip(f"Dataset not found at {data_dir}")
    return load_csv(data_dir)


@pytest.fixture(scope="session")
def client(d):
    if not os.environ.get("DATABASE_URL"):
        app_main._DATA = d
    with TestClient(app_main.app) as c:
        yield c


@pytest.fixture(scope="session")
def nov(d):
    return backtest(d, "2026-11-01", "2026-11")


@pytest.fixture(scope="session")
def dec15(d):
    eng = Engine(d, "2026-12-15")
    df, excluded = eng.score_month("2026-12")
    return eng, df, excluded
