from pathlib import Path

import numpy as np
import pandas as pd

from app.engine import Engine, chase_list

GOLDEN_DIR = Path(__file__).resolve().parent / "golden"

LINE_COLS = [
    "plan_line_id",
    "build_date",
    "so_id",
    "fg_code",
    "planned_qty",
    "built_qty",
    "price",
    "price_missing",
    "expected_qty",
]


def _assert_lines_match(actual: pd.DataFrame, golden_name: str) -> None:
    gold = pd.read_csv(GOLDEN_DIR / golden_name)
    got = actual[LINE_COLS].reset_index(drop=True).copy()
    got["build_date"] = got["build_date"].dt.strftime("%Y-%m-%d")

    assert list(got.columns) == list(gold.columns)
    assert len(got) == len(gold)

    for col in ("plan_line_id", "build_date", "so_id", "fg_code"):
        assert list(got[col]) == list(gold[col]), f"Mismatch in column {col} for {golden_name}"

    for col in ("planned_qty", "built_qty"):
        assert (got[col].to_numpy() == gold[col].to_numpy()).all(), f"Mismatch in {col}"

    assert (got["price_missing"].to_numpy() == gold["price_missing"].to_numpy()).all()

    for col in ("price", "expected_qty"):
        np.testing.assert_allclose(got[col].to_numpy(), gold[col].to_numpy(), rtol=0.0, atol=1e-9)


def test_golden_lines_nov1(nov):
    _, df, _, _ = nov
    _assert_lines_match(df, "lines_nov1.csv")


def test_golden_lines_dec15(dec15):
    _, df, _ = dec15
    _assert_lines_match(df, "lines_dec15.csv")


def test_golden_lines_jan_draft(d):
    eng = Engine(d, "2026-12-15")
    df, _ = eng.score_month("2027-01")
    _assert_lines_match(df, "lines_jan_draft.csv")


def test_golden_chase_dec15(dec15):
    eng, df, _ = dec15
    ch = chase_list(eng, df).copy()
    ch["parts"] = ch["parts"].map(lambda xs: "|".join(xs))

    gold = pd.read_csv(GOLDEN_DIR / "chase_dec15.csv")
    assert len(ch) == len(gold)

    for col in ("event", "kind", "po_id", "vendor_id", "buyer_id", "so_id", "parts"):
        got_vals = ["" if pd.isna(x) else str(x) for x in ch[col]]
        gold_vals = ["" if pd.isna(x) else str(x) for x in gold[col]]
        assert got_vals == gold_vals, f"Mismatch in chase column {col}"

    np.testing.assert_allclose(
        ch["value_gain"].to_numpy(),
        gold["value_gain"].to_numpy(),
        rtol=1e-9,
        atol=1e-9,
    )
