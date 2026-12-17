import asyncio
import os
from pathlib import Path
import subprocess
import sys

import pandas as pd
import pytest
from sqlalchemy import create_engine

from app.engine import Engine, load_csv, select_plan
import app.main as app_main
from tests.synthetic import make_synthetic


def test_edge_api_4xx_guards(d, client):
    eng = Engine(d, "2026-10-01")
    assert pd.isna(eng.snapshot_used)
    df, _ = eng.score_month("2026-10")
    assert len(df) > 0

    with pytest.raises(ValueError, match="no plan lines for 2028-05"):
        select_plan(d["production_plan"], "2028-05")
    with pytest.raises(ValueError, match="no plan lines for 2028-05"):
        Engine(d, "2026-12-15").score_month("2028-05")

    bad_400 = [
        "/api/month?as_of=2026-10-01&month=2026-10",
        "/api/months?as_of=2026-10-01&month=2026-10",
        "/api/orders?as_of=2026-10-01&month=2026-10",
        "/api/backtest?as_of=2026-10-01&month=2026-11",
        "/api/inbox?as_of=2026-10-01&month=2026-12",
        "/api/data-issues?as_of=2026-10-01&month=2026-12",
        "/api/score?as_of=2026-12-15&month=2028-05",
        "/api/month?as_of=2026-12-15&month=2028-05",
        "/api/orders?as_of=2026-12-15&month=2028-05",
        "/api/backtest?as_of=2026-11-01&month=2028-05",
        "/api/backtest?as_of=2026-11-01&month=2026-11&plan_until=2026-10-01",
        "/api/month?as_of=not-a-date&month=2026-12",
        "/api/month?as_of=2026-02-30&month=2026-12",
        "/api/month?as_of=2026-12-15&month=2026-13",
        "/api/month?as_of=2026-12-15&month=dec",
        "/api/days/not-a-date?as_of=2026-12-15",
        "/api/backtest?as_of=2026-11-01&month=2026-11&late_cover_rate=1.5",
    ]
    for url in bad_400:
        r = client.get(url)
        assert r.status_code == 400, f"{url} -> {r.status_code}"
        assert isinstance(r.json().get("detail"), str)

    bad_404 = [
        "/api/days/2026-12-20?as_of=2026-12-15&month=2026-12",
        "/api/orders/SO-UNKNOWN",
        "/api/orders/SO-UNKNOWN/products/CH-90-BB",
        "/api/pos/PO-UNKNOWN",
        "/api/vendors/V-UNKNOWN",
    ]
    for url in bad_404:
        r = client.get(url)
        assert r.status_code == 404, f"{url} -> {r.status_code}"
        assert isinstance(r.json().get("detail"), str)

    r_bad_date = client.post(
        "/api/whatif",
        json={"as_of": "2026-12-15", "month": "2026-12", "overrides": {"PO-4785": "bad-date"}},
    )
    assert r_bad_date.status_code == 400


def test_lookahead_strict_cutoff_boundary():
    d = make_synthetic(
        stock={"RM-A": 0, "RM-B": 100},
        po_rows=[
            {
                "po_id": "PO-CUTOFF",
                "vendor_id": "V01",
                "buyer_id": "P08",
                "so_id": "SO-1",
                "created_at": "2026-11-01 00:00",
                "approved_at": "2026-11-01 00:00",
                "currency": "INR",
                "status": "approved",
            }
        ],
        po_line_rows=[
            {
                "po_line_id": "PO-CUTOFF-1",
                "po_id": "PO-CUTOFF",
                "rm_code": "RM-A",
                "qty": 100,
                "unit_price": 100.0,
                "promised_date": "2026-11-01",
                "qty_received": 100,
            }
        ],
        receipt_rows=[
            {
                "receipt_id": "REC-CUTOFF",
                "po_line_id": "PO-CUTOFF-1",
                "gate_date": "2026-11-01",
                "grn_date": "2026-11-01",
                "qty": 100,
            }
        ],
        qc_rows=[
            {
                "qc_id": "QC-CUTOFF",
                "receipt_id": "REC-CUTOFF",
                "checked_at": "2026-11-01 00:00",
                "qty_passed": 100,
                "qty_rejected": 0,
                "checked_by": "P01",
            }
        ],
        actual_rows=[
            {
                "build_date": "2026-11-01",
                "so_id": "SO-1",
                "fg_code": "FG-1",
                "built_qty": 10,
            }
        ],
        planned_qty=100,
    )

    eng = Engine(d, "2026-11-01", params={"late_cover_rate": 0.0})
    cutoff = pd.Timestamp("2026-11-01")
    audit = eng.audit()
    assert audit["po_created_at"] < cutoff
    assert audit["po_approved_at"] < cutoff
    assert audit["receipt_grn_date"] < cutoff
    assert pd.isna(audit["qc_checked_at"]) or audit["qc_checked_at"] < cutoff
    assert pd.isna(audit["build_date"]) or audit["build_date"] < cutoff
    assert "PO-CUTOFF" not in set(eng.po["po_id"])
    assert "REC-CUTOFF" not in set(eng.rc["receipt_id"])
    assert "QC-CUTOFF" not in set(eng._qc["qc_id"])
    assert len(eng.act) == 0

    df, _ = eng.score_month("2026-11")
    assert int(df.iloc[0]["built_qty"]) == 0
    assert float(df.iloc[0]["expected_qty"]) == pytest.approx(0.0, abs=1e-9)


def test_missing_data_friendly_failure(tmp_path):
    backend_root = str(Path(__file__).resolve().parents[1])
    env = {**os.environ, "DATA_DIR": str(tmp_path / "does_not_exist")}

    res = subprocess.run(
        [sys.executable, "-m", "app.seed"],
        cwd=backend_root,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert res.returncode != 0
    assert "data/ not found" in res.stderr
    assert "Traceback" not in res.stderr

    # Missing a single CSV inside tables/ also prints a single friendly line
    tables_dir = tmp_path / "partial_data" / "tables"
    tables_dir.mkdir(parents=True)
    (tmp_path / "partial_data" / "bonus").mkdir(parents=True)
    env2 = {**os.environ, "DATA_DIR": str(tmp_path / "partial_data")}
    res2 = subprocess.run(
        [sys.executable, "-m", "app.seed"],
        cwd=backend_root,
        env=env2,
        capture_output=True,
        text=True,
        check=False,
    )
    assert res2.returncode != 0
    assert "data/ not found" in res2.stderr
    assert "Traceback" not in res2.stderr

    with pytest.raises(FileNotFoundError, match="data/ not found"):
        load_csv(tmp_path / "does_not_exist")


def test_api_lifespan_missing_db_friendly_exit(tmp_path, monkeypatch, capsys):
    empty_db = create_engine(f"sqlite:///{tmp_path / 'empty.db'}")
    monkeypatch.setenv("DATABASE_URL", str(empty_db.url))
    monkeypatch.setattr(app_main, "get_engine", lambda: empty_db)
    monkeypatch.setattr(app_main, "_DATA", {})

    async def _enter():
        async with app_main.lifespan(app_main.app):
            pass

    with pytest.raises(SystemExit) as exc:
        asyncio.run(_enter())
    assert exc.value.code == 1
    err = capsys.readouterr().err
    assert "data/ not found" in err
