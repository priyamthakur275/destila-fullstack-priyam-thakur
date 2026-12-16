import pytest

from app.engine import Engine, chase_list, rollup


def test_whatif_matches_chase_gain(d, dec15):
    base_eng, base_df, _ = dec15
    base_ev = float(rollup(base_df, "month")["expected_value"].iloc[0])

    ch = chase_list(base_eng, base_df)
    po_row = ch[ch["event"] == "PO-4785"].iloc[0]
    chase_gain = float(po_row["value_gain"])

    ov_eng = Engine(d, "2026-12-15", overrides={"PO-4785": "2026-12-16"})
    ov_df, _ = ov_eng.score_month("2026-12")
    ov_ev = float(rollup(ov_df, "month")["expected_value"].iloc[0])

    delta = ov_ev - base_ev
    assert chase_gain == pytest.approx(11_535_512.25, abs=0.01)
    assert delta == pytest.approx(chase_gain, abs=0.01)
    assert delta == pytest.approx(11_535_512.25, abs=0.01)
