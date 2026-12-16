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
