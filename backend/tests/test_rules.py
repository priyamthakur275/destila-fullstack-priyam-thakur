import pandas as pd
import pytest

from app.engine import PARAMS, Engine
from tests.synthetic import make_synthetic


def test_same_truck_rule():
    d = make_synthetic(
        stock={"RM-A": 0, "RM-B": 0},
        po_rows=[
            {
                "po_id": "PO-TRUCK-1",
                "vendor_id": "V01",
                "buyer_id": "P08",
                "so_id": "SO-1",
                "created_at": "2026-10-15 10:00",
                "approved_at": "2026-10-16 12:00",
                "currency": "INR",
                "status": "approved",
            }
        ],
        po_line_rows=[
            {
                "po_line_id": "PO-TRUCK-1-1",
                "po_id": "PO-TRUCK-1",
                "rm_code": "RM-A",
                "qty": 100,
                "unit_price": 100.0,
                "promised_date": "2026-10-20",
                "qty_received": 0,
            },
            {
                "po_line_id": "PO-TRUCK-1-2",
                "po_id": "PO-TRUCK-1",
                "rm_code": "RM-B",
                "qty": 100,
                "unit_price": 150.0,
                "promised_date": "2026-10-20",
                "qty_received": 0,
            },
        ],
        planned_qty=100,
    )

    eng = Engine(d, "2026-11-01")
    df, _ = eng.score_month("2026-11")
    segs = df.iloc[0]["segments"]
    assert len(segs) >= 1

    for _, evs, seg_p, _ in segs:
        assert list(evs.keys()) == ["PO-TRUCK-1"]
        ev_p = evs["PO-TRUCK-1"]
        assert 0.0 < ev_p < 1.0
        assert seg_p == pytest.approx(ev_p, abs=1e-12)


def test_partial_credit_no_po():
    d = make_synthetic(
        stock={"RM-A": 60, "RM-B": 100},
        planned_qty=100,
    )
    as_of = pd.Timestamp("2026-11-01")
    eng = Engine(d, as_of)
    df, _ = eng.score_month("2026-11")

    month_end = pd.Period("2026-11").end_time.normalize()
    deadline = max(month_end - pd.Timedelta(days=PARAMS["ready_buffer_days"]), as_of)
    days_left = (deadline - as_of).days
    expected = 60 + 40 * PARAMS["late_cover_rate"] * min(1.0, days_left / 30)

    assert float(df.iloc[0]["expected_qty"]) == pytest.approx(expected, abs=1e-9)


def test_bom_pending_cancelled_and_missing_price(d, dec15):
    _, df_dec, excluded = dec15
    df_jan, _ = Engine(d, "2026-12-15").score_month("2027-01")
    all_lines = pd.concat([df_dec, df_jan], ignore_index=True)

    pending_lines = all_lines[all_lines["fg_code"].isin(["CH-90-BC", "HB-4B-BR"])]
    todo_pending = pending_lines[(pending_lines["planned_qty"] - pending_lines["built_qty"]) > 0]
    assert len(todo_pending) > 0
    assert (todo_pending["expected_qty"] == todo_pending["built_qty"]).all()

    cancelled_sos = set(d["sales_orders"][d["sales_orders"]["status"] == "cancelled"]["so_id"])
    assert len(excluded) == 3
    assert set(excluded["so_id"]).issubset(cancelled_sos)

    missing_price_rows = df_dec[df_dec["price_missing"]]
    assert len(missing_price_rows) >= 1
    assert missing_price_rows["price"].notna().all()
