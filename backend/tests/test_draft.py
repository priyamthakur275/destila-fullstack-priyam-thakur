import pytest

from app.engine import Engine, rollup


def test_january_draft_plan(d):
    eng = Engine(d, "2026-12-15")
    df, _ = eng.score_month("2027-01")
    readiness = float(rollup(df, "month")["readiness"].iloc[0])

    assert eng.plan_version == "2027-01 draft v1"
    assert eng.plan_status == "draft"
    assert readiness == pytest.approx(0.402, abs=0.005)
