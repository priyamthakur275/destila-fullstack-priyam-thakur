import pytest

from app.engine import backtest


def test_nov_backtest(nov):
    _, _, _, s = nov
    assert s["pred_qty"] == pytest.approx(0.5218, abs=0.005)
    assert s["act_qty"] == pytest.approx(0.540, abs=0.001)
    assert s["pred_val"] == pytest.approx(0.4866, abs=0.005)


def test_dec_half_month_backtest(d):
    _, _, _, s = backtest(
        d,
        "2026-12-01",
        "2026-12",
        dict(horizon_end="2026-12-14", plan_until="2026-12-14"),
    )
    assert s["pred_qty"] == pytest.approx(0.3457, abs=0.005)
    assert s["act_qty"] == pytest.approx(0.326, abs=0.002)


def test_backtest_cutoffs_endpoint(client):
    r = client.get("/api/backtest/cutoffs")
    assert r.status_code == 200
    rows = r.json()["rows"]
    assert len(rows) == 7

    expected = [
        ("2026-11-01", "1-30 Nov", 52.18, 53.99, 48.66, 51.28, 26.94, 57),
        ("2026-11-08", "1-30 Nov", 49.05, 53.99, 45.09, 51.28, 27.30, 57),
        ("2026-11-15", "1-30 Nov", 47.54, 53.99, 44.37, 51.28, 21.62, 57),
        ("2026-11-22", "1-30 Nov", 49.50, 53.99, 46.11, 51.28, 12.05, 57),
        ("2026-12-01", "1-14 Dec", 34.57, 32.58, 33.68, 32.97, 16.62, 34),
        ("2026-12-08", "1-14 Dec", 35.33, 32.58, 35.31, 32.97, 6.13, 34),
        ("2026-12-08", "8-14 Dec only", 26.47, 24.00, 28.50, 25.82, 8.92, 21),
    ]
    for row, (cutoff, window, pc, bc, pv, bv, miss, pairs) in zip(rows, expected, strict=True):
        assert row["cutoff"] == cutoff
        assert row["window"] == window
        assert row["pred_count_pct"] == pytest.approx(pc, abs=0.05)
        assert row["built_count_pct"] == pytest.approx(bc, abs=0.05)
        assert row["pred_value_pct"] == pytest.approx(pv, abs=0.05)
        assert row["built_value_pct"] == pytest.approx(bv, abs=0.05)
        assert row["avg_miss_pts"] == pytest.approx(miss, abs=0.05)
        assert row["pairs"] == pairs
        assert row["gap_pts"] == pytest.approx(pc - bc, abs=0.05)
