import pytest

from app.engine import rollup


def test_dec15_headline(dec15):
    eng, df, _ = dec15
    m = rollup(df, "month")
    assert float(m["readiness"].iloc[0]) == pytest.approx(0.4277, abs=0.005)
    assert eng.plan_status == "final"
