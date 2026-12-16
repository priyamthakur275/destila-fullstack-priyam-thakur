import pytest

from app.engine import rollup


def test_rollup_totals_agree(dec15):
    _, df, _ = dec15
    month_val = float(rollup(df, "month")["expected_value"].iloc[0])
    month_plan_val = float(rollup(df, "month")["planned_value"].iloc[0])

    for level in ("day", "order", "product"):
        r = rollup(df, level)
        assert float(r["expected_value"].sum()) == pytest.approx(month_val, abs=0.01)
        assert float(r["planned_value"].sum()) == pytest.approx(month_plan_val, abs=0.01)
