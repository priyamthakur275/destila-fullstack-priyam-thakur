import os

from fastapi.testclient import TestClient
import pytest

from app.db import get_engine
from app.engine import backtest, load_db
from app.main import app


def test_db_matches_csv(d):
    if not os.environ.get("DATABASE_URL"):
        pytest.skip("DATABASE_URL is not set")

    db_data = load_db(get_engine())
    assert set(db_data.keys()) == set(d.keys())

    for name in d:
        assert len(db_data[name]) == len(d[name]), f"Row count mismatch on {name}"
        assert list(db_data[name].columns) == list(d[name].columns), f"Columns mismatch on {name}"
        for col in d[name].columns:
            assert db_data[name][col].dtype == d[name][col].dtype, (
                f"Dtype mismatch on {name}.{col}: db={db_data[name][col].dtype} vs csv={d[name][col].dtype}"
            )

    _, _, _, csv_stats = backtest(d, "2026-11-01", "2026-11")
    _, _, _, db_stats = backtest(db_data, "2026-11-01", "2026-11")

    assert float(db_stats["pred_qty"]) == pytest.approx(float(csv_stats["pred_qty"]), abs=1e-12)
    assert float(db_stats["pred_val"]) == pytest.approx(float(csv_stats["pred_val"]), abs=1e-12)


def test_fastapi_endpoints():
    if not os.environ.get("DATABASE_URL"):
        pytest.skip("DATABASE_URL is not set")

    with TestClient(app) as client:
        r_health = client.get("/api/health")
        assert r_health.status_code == 200
        body = r_health.json()
        assert body["status"] == "ok"
        assert body["tables"]["sales_orders"] == 132

        r_score = client.get("/api/score")
        assert r_score.status_code == 200
        s_body = r_score.json()
        assert s_body["as_of"] == "2026-12-15"
        assert s_body["month"] == "2026-12"
        assert s_body["plan_status"] == "final"
        assert s_body["readiness"] == pytest.approx(0.4277, abs=0.005)
        assert s_body["excluded_cancelled_lines"] == 3

        assert client.get("/api/score?as_of=not-a-date&month=2026-12").status_code == 400
        assert client.get("/api/score?as_of=2026-12-15&month=2028-05").status_code == 400
