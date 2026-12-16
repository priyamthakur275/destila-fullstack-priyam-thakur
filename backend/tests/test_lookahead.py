import pandas as pd

from app.engine import Engine


def test_no_lookahead_nov1(d):
    cutoff = pd.Timestamp("2026-11-01")
    audit = Engine(d, "2026-11-01").audit()

    strict_keys = [
        "po_created_at",
        "po_approved_at",
        "receipt_grn_date",
        "qc_checked_at",
        "build_date",
    ]
    for key in strict_keys:
        assert pd.notna(audit[key]), f"{key} should not be NaT"
        assert audit[key] < cutoff, f"{key}={audit[key]} leaked past {cutoff}"

    assert pd.notna(audit["snapshot_date"])
    assert audit["snapshot_date"] <= cutoff
