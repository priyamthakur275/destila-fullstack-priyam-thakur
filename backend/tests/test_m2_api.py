import time

import pytest

from app.engine import fit_late_cover, product_parts
import app.main as app_main


def test_fit_late_cover(d):
    nov_fit = fit_late_cover(d, "2026-11-01")
    assert nov_fit["late_cover_rate"] == pytest.approx(0.25, abs=1e-9)
    assert nov_fit["fitted_on"] == ["2026-10"]

    dec_fit = fit_late_cover(d, "2026-12-15")
    assert dec_fit["late_cover_rate"] == pytest.approx(0.25, abs=1e-9)
    assert dec_fit["fitted_on"] == ["2026-10", "2026-11"]


def test_api_month_and_lost_by_reason(client):
    resp = client.get("/api/month")
    assert resp.status_code == 200
    body = resp.json()

    assert body["context"]["as_of"] == "2026-12-15"
    assert body["context"]["month"] == "2026-12"
    assert body["context"]["plan_status"] == "final"
    assert body["context"]["late_cover_rate"] == pytest.approx(0.25, abs=1e-9)
    assert body["context"]["fitted_on"] == ["2026-10", "2026-11"]

    assert body["readiness"] == pytest.approx(0.4277, abs=0.005)
    days_ev = sum(day["expected_value"] for day in body["days"])
    assert days_ev == pytest.approx(body["expected_value"], abs=0.01)

    lost_total = sum(body["lost_by_reason"].values())
    assert lost_total == pytest.approx(body["value_at_risk"], abs=1.0)
    assert body["value_at_risk"] == pytest.approx(134_457_621.79, abs=1.0)
    assert len(body["top_actions"]) == 5


def test_order_agreement_december(client, dec15):
    _, df, _ = dec15
    month_body = client.get("/api/month").json()

    order_ids = sorted(df["so_id"].unique())
    total_orders_ev = 0.0
    for so_id in order_ids:
        r = client.get(f"/api/orders/{so_id}")
        assert r.status_code == 200
        ob = r.json()
        prods_ev = sum(p["expected_value"] for p in ob["products"])
        assert prods_ev == pytest.approx(ob["expected_value"], abs=0.01)
        total_orders_ev += ob["expected_value"]

    assert total_orders_ev == pytest.approx(month_body["expected_value"], abs=0.01)


def test_parts_breakdown_december(d, dec15):
    eng, df, _ = dec15
    bom = d["bom"]

    pair_todo = (
        df.assign(todo=df["planned_qty"] - df["built_qty"])
        .groupby(["so_id", "fg_code"])["todo"]
        .sum()
    )
    active_pairs = [pair for pair, td in pair_todo.items() if td > 0]
    assert len(active_pairs) > 0

    for so_id, fg_code in active_pairs:
        expected_rms = set(bom[bom["fg_code"] == fg_code]["rm_code"])
        parts = product_parts(eng, df, so_id, fg_code)
        got_rms = [p["rm_code"] for p in parts]

        assert len(got_rms) == len(expected_rms)
        assert set(got_rms) == expected_rms

        for p in parts:
            if p["pooled"]:
                assert p["status"] == "Common stock"
                assert p["lots"] == []
            for lot in p["lots"]:
                if lot["needed"]:
                    assert lot["p"] is not None
                    assert 0.0 <= lot["p"] <= 1.0
                else:
                    assert lot["p"] is None


def test_chase_and_whatif_po4785(client):
    r_chase = client.get("/api/chase?limit=5")
    assert r_chase.status_code == 200
    rows = r_chase.json()["rows"]
    assert len(rows) == 5

    top = rows[0]
    assert top["rank"] == 1
    assert top["event"] == "PO-4785"
    assert top["kind"] == "po"
    assert top["action"].startswith("Approve PO-4785")
    assert top["owner"]["person_id"] == "P07"
    assert top["owner"]["name"] == "Manish Gupta"
    assert top["owner"]["role"] == "Purchase head"
    assert top["value_gain"] == pytest.approx(11_535_512.25, abs=0.01)

    r_wi = client.post(
        "/api/whatif",
        json={
            "as_of": "2026-12-15",
            "month": "2026-12",
            "overrides": {"PO-4785": "2026-12-16"},
        },
    )
    assert r_wi.status_code == 200
    wi = r_wi.json()
    assert wi["value_delta"] == pytest.approx(top["value_gain"], abs=0.01)
    assert wi["value_delta"] == pytest.approx(11_535_512.25, abs=0.01)
    assert wi["after"]["expected_value"] - wi["before"]["expected_value"] == pytest.approx(
        wi["value_delta"], abs=0.01
    )


def test_whatif_unknown_event_returns_400(client):
    r = client.post(
        "/api/whatif",
        json={
            "as_of": "2026-12-15",
            "month": "2026-12",
            "overrides": {"PO-DOES-NOT-EXIST": "2026-12-16"},
        },
    )
    assert r.status_code == 400


def test_draft_month_endpoint(client):
    r = client.get("/api/month?month=2027-01")
    assert r.status_code == 200
    body = r.json()
    assert body["context"]["plan_status"] == "draft"
    assert body["context"]["plan_version"] == "2027-01 draft v1"
    assert body["readiness"] == pytest.approx(0.402, abs=0.005)


def test_backtest_endpoint(client):
    r_nov = client.get("/api/backtest")
    assert r_nov.status_code == 200
    nov = r_nov.json()
    assert nov["summary"]["pred_qty"] == pytest.approx(0.5218, abs=0.005)
    assert sum(b["pairs"] for b in nov["calibration"]) == 57

    r_dec = client.get(
        "/api/backtest?as_of=2026-12-01&month=2026-12&plan_until=2026-12-14&horizon_end=2026-12-14"
    )
    assert r_dec.status_code == 200
    dec = r_dec.json()
    assert dec["summary"]["pred_qty"] == pytest.approx(0.3457, abs=0.005)


def test_data_issues_live_counts(client):
    r = client.get("/api/data-issues")
    assert r.status_code == 200
    issues = {item["id"]: item for item in r.json()["issues"]}

    assert issues["D1"]["count"]["naive"] == pytest.approx(1_797_181_034.0, abs=0.01)
    assert issues["D1"]["count"]["deduplicated"] == pytest.approx(347_967_769.0, abs=0.01)
    assert issues["D2"]["count"] == 5
    assert issues["D3"]["count"] == 44
    assert issues["D4"]["count"] == {"parts": 3, "inbox_rows": 54, "ledger_covered": 28}
    assert issues["D6"]["count"] == 3
    assert issues["D7"]["count"] == 1
    assert issues["D8"]["count"] == {"empty_gate_dates": 346, "grn_before_gate": 6}
    assert issues["D9"]["count"] == 24
    assert issues["D10"]["count"] == 7
    assert issues["D11"]["count"] == 2
    assert issues["D12"]["count"] == 8
    assert "RM-TCH-0001/SO-154" in issues["D12"]["examples"]
    assert issues["D13"]["count"]["receipts"] == 2196
    assert issues["D13"]["count"]["quality_checks"] == 2172
    assert issues["D14"]["count"] == 0

    r_nov = client.get("/api/data-issues?as_of=2026-11-01&month=2026-11")
    assert r_nov.status_code == 200
    nov_issues = {item["id"]: item for item in r_nov.json()["issues"]}
    assert nov_issues["D14"]["count"] > 0


def test_inbox_endpoint(client):
    r = client.get("/api/inbox")
    assert r.status_code == 200
    body = r.json()

    rows = body["rows"]
    summary = body["summary"]
    assert len(rows) == 518
    assert summary["totals"]["rows"] == 518
    assert summary["totals"]["value_at_risk"] == pytest.approx(347_967_769.0, abs=0.01)

    stage_counts = {item["stage"]: item["rows"] for item in summary["by_stage"]}
    assert stage_counts == {
        "BOM not approved": 28,
        "PO not raised": 77,
        "PO awaiting approval": 46,
        "PO raised (with supplier)": 132,
        "Partly received": 41,
        "In quality check": 13,
        "Received, short": 181,
    }

    mismatch_count = sum(1 for row in rows if row["usable_mismatch"])
    assert mismatch_count == 28

    counted_sum = sum(
        (row["value_at_risk"] or 0.0) for row in rows if row["var_counted"]
    )
    assert counted_sum == pytest.approx(summary["totals"]["value_at_risk"], abs=0.01)
    assert summary["note"] == "Orders can involve several owners, so owner totals overlap."


def test_drilldown_endpoints_and_404s(client):
    r_months = client.get("/api/months")
    assert r_months.status_code == 200
    months = {m["month"]: m for m in r_months.json()["months"]}
    assert set(months.keys()) == {"2026-10", "2026-11", "2026-12", "2027-01"}
    assert months["2026-11"]["is_past"] is True
    assert months["2027-01"]["plan_status"] == "draft"

    r_day = client.get("/api/days/2026-12-15")
    assert r_day.status_code == 200
    assert len(r_day.json()["orders"]) > 0

    r_pair = client.get("/api/orders/SO-144/products/HB-4B-GB?as_of=2026-11-01&month=2026-11")
    assert r_pair.status_code == 200
    assert len(r_pair.json()["parts"]) == 13

    r_po = client.get("/api/pos/PO-4785")
    assert r_po.status_code == 200
    assert r_po.json()["header"]["approved_at"] == "not approved"

    r_ven = client.get("/api/vendors/V26")
    assert r_ven.status_code == 200
    assert r_ven.json()["vendor_id"] == "V26"

    assert client.get("/api/orders/SO-UNKNOWN").status_code == 404
    assert client.get("/api/pos/PO-UNKNOWN").status_code == 404
    assert client.get("/api/vendors/V-UNKNOWN").status_code == 404


def test_speed_budgets(client):
    # Ensure /api/month is warm
    client.get("/api/month")
    t0 = time.perf_counter()
    r_warm = client.get("/api/month")
    warm_elapsed = time.perf_counter() - t0
    assert r_warm.status_code == 200
    assert warm_elapsed < 0.300, f"Warm /api/month took {warm_elapsed:.3f}s (>= 0.300s)"

    # Cold what-if (clear caches first)
    app_main._clear_all_caches()
    t1 = time.perf_counter()
    r_cold = client.post(
        "/api/whatif",
        json={
            "as_of": "2026-12-15",
            "month": "2026-12",
            "overrides": {"PO-4827": "2026-12-17"},
        },
    )
    cold_elapsed = time.perf_counter() - t1
    assert r_cold.status_code == 200
    assert cold_elapsed < 5.0, f"Cold /api/whatif took {cold_elapsed:.3f}s (>= 5.0s)"
