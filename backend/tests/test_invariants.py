from __future__ import annotations

from datetime import date, timedelta
import math
import time

import numpy as np
import pandas as pd
import pytest

from app.engine import backtest, select_plan
import app.main as app_main

AS_OF_DATES = ("2026-11-01", "2026-12-01", "2026-12-08", "2026-12-15")
TEST_MONTHS = ("2026-11", "2026-12", "2027-01")
ALL_PLAN_MONTHS = ("2026-10", "2026-11", "2026-12", "2027-01")

PROB_KEYS = {
    "readiness",
    "readiness_qty",
    "value_readiness",
    "p",
    "pred_qty",
    "act_qty",
    "pred_val",
    "act_val",
    "predicted_mean",
    "actual_mean",
    "late_cover_rate",
    "p_arrive_by_month_end",
    "pct_received",
    "qc_yield",
}

NON_NEG_KEYS = {"vendor_factor"}


@pytest.fixture(scope="module", autouse=True)
def _print_invariant_summary():
    RESULTS_LOG.clear()
    yield
    print("\n=== INVARIANT SUMMARY ===")
    print("invariant | cases | result")
    for inv, cases, status, fails in RESULTS_LOG:
        print(f"{inv} | {cases} | {status}")
        for msg in fails[:10]:
            print(f"  FAIL: {msg}")

RESULTS_LOG: list[tuple[str, int, str, list[str]]] = []


def _record(invariant: str, cases: int, failures: list[str]) -> None:
    status = "PASS" if not failures else f"FAIL ({len(failures)})"
    RESULTS_LOG.append((invariant, cases, status, failures))
    if failures:
        preview = "\n".join(failures[:15])
        pytest.fail(f"{invariant} failed {len(failures)}/{cases} checks:\n{preview}")


def _check_bounds_recursive(
    obj: object,
    path: str,
    failures: list[str],
    counter: list[int],
    parent: dict | None = None,
) -> None:
    if isinstance(obj, dict):
        for k, v in obj.items():
            _check_bounds_recursive(v, f"{path}.{k}", failures, counter, obj)
    elif isinstance(obj, list):
        for idx, item in enumerate(obj):
            _check_bounds_recursive(item, f"{path}[{idx}]", failures, counter, None)
    elif isinstance(obj, bool):
        return
    elif isinstance(obj, (int, float)):
        counter[0] += 1
        val = float(obj)
        if not math.isfinite(val):
            failures.append(f"non-finite number at {path}: got={obj!r}")
            return
        key = path.rsplit(".", 1)[-1].split("[", 1)[0]
        if key in PROB_KEYS and not (0.0 <= val <= 1.0 + 1e-9):
            failures.append(f"probability out of [0,1] at {path}: got={val}")
        elif key in NON_NEG_KEYS and val < 0.0:
            failures.append(f"negative factor at {path}: got={val}")
    elif obj is None and parent is not None:
        key = path.rsplit(".", 1)[-1]
        if key == "p" and parent.get("needed") is True:
            failures.append(f"unexpected null probability at {path}: parent={parent!r}")
        elif key in {"predicted_mean", "actual_mean"} and int(parent.get("pairs", 0)) > 0:
            failures.append(f"unexpected null bucket mean at {path}: pairs={parent.get('pairs')}")
        elif key == "readiness":
            failures.append(f"unexpected null readiness at {path}")


@pytest.mark.slow
def test_i1_bounds(client, d):
    failures: list[str] = []
    cases = [0]

    for as_of in AS_OF_DATES:
        r_months = client.get(f"/api/months?as_of={as_of}")
        assert r_months.status_code == 200
        _check_bounds_recursive(r_months.json(), f"months@{as_of}", failures, cases)

        r_bt_cut = client.get("/api/backtest/cutoffs")
        assert r_bt_cut.status_code == 200
        _check_bounds_recursive(r_bt_cut.json(), f"backtest_cutoffs@{as_of}", failures, cases)

        for month in TEST_MONTHS:
            r_m = client.get(f"/api/month?as_of={as_of}&month={month}")
            assert r_m.status_code == 200
            m_data = r_m.json()
            _check_bounds_recursive(m_data, f"month@{as_of}/{month}", failures, cases)

            if m_data["days"]:
                d0 = m_data["days"][0]["build_date"]
                r_d = client.get(f"/api/days/{d0}?as_of={as_of}&month={month}")
                assert r_d.status_code == 200
                _check_bounds_recursive(r_d.json(), f"day({d0})@{as_of}/{month}", failures, cases)

            r_ords = client.get(f"/api/orders?as_of={as_of}&month={month}")
            assert r_ords.status_code == 200
            ords_data = r_ords.json()
            _check_bounds_recursive(ords_data, f"orders@{as_of}/{month}", failures, cases)

            if ords_data["orders"]:
                so0 = ords_data["orders"][0]["so_id"]
                r_ord = client.get(f"/api/orders/{so0}?as_of={as_of}&month={month}")
                assert r_ord.status_code == 200
                ord_data = r_ord.json()
                _check_bounds_recursive(ord_data, f"order({so0})@{as_of}/{month}", failures, cases)

                if ord_data["products"]:
                    fg0 = ord_data["products"][0]["fg_code"]
                    r_prod = client.get(
                        f"/api/orders/{so0}/products/{fg0}?as_of={as_of}&month={month}"
                    )
                    assert r_prod.status_code == 200
                    _check_bounds_recursive(
                        r_prod.json(),
                        f"product({so0}/{fg0})@{as_of}/{month}",
                        failures,
                        cases,
                    )

            r_chase = client.get(f"/api/chase?as_of={as_of}&month={month}&limit=500")
            assert r_chase.status_code == 200
            chase_data = r_chase.json()
            _check_bounds_recursive(chase_data, f"chase@{as_of}/{month}", failures, cases)

            try_rows = [row for row in chase_data["rows"] if row["kind"] in {"po", "balance", "qc"}]
            if try_rows:
                tom = (date.fromisoformat(as_of) + timedelta(days=1)).isoformat()
                ev0 = try_rows[0]["event"]
                r_wi = client.post(
                    "/api/whatif",
                    json={"as_of": as_of, "month": month, "overrides": {ev0: tom}},
                )
                assert r_wi.status_code == 200
                _check_bounds_recursive(r_wi.json(), f"whatif({ev0})@{as_of}/{month}", failures, cases)

        po_sub = d["purchase_orders"][d["purchase_orders"]["created_at"] < pd.Timestamp(as_of)]
        for po_id in po_sub["po_id"].astype(str).head(5):
            r_po = client.get(f"/api/pos/{po_id}?as_of={as_of}&month=2026-12")
            assert r_po.status_code == 200
            _check_bounds_recursive(r_po.json(), f"po({po_id})@{as_of}", failures, cases)

        for vid in d["vendors"]["vendor_id"].astype(str).head(5):
            r_v = client.get(f"/api/vendors/{vid}?as_of={as_of}&month=2026-12")
            assert r_v.status_code == 200
            _check_bounds_recursive(r_v.json(), f"vendor({vid})@{as_of}", failures, cases)

    for bt_as_of, bt_month, extra in [
        ("2026-11-01", "2026-11", ""),
        ("2026-12-01", "2026-12", "&plan_until=2026-12-14&horizon_end=2026-12-14"),
    ]:
        r_bt = client.get(f"/api/backtest?as_of={bt_as_of}&month={bt_month}{extra}")
        assert r_bt.status_code == 200
        _check_bounds_recursive(r_bt.json(), f"backtest@{bt_as_of}/{bt_month}", failures, cases)

    _record("I1 Bounds", cases[0], failures)


@pytest.mark.slow
def test_i2_rollups_add_up(client):
    failures: list[str] = []
    cases = 0

    for as_of in AS_OF_DATES:
        for month in TEST_MONTHS:
            r_m = client.get(f"/api/month?as_of={as_of}&month={month}")
            assert r_m.status_code == 200
            m = r_m.json()

            cases += 1
            parts_sum = m["built_value"] + m["likely_to_build_value"] + m["value_at_risk"]
            if not math.isclose(m["planned_value"], parts_sum, rel_tol=1e-6, abs_tol=1e-6):
                failures.append(
                    f"month planned!=built+likely+var ({as_of}/{month}): "
                    f"expected={m['planned_value']}, got={parts_sum}"
                )

            cases += 1
            days_ev = sum(day["expected_value"] for day in m["days"])
            if not math.isclose(days_ev, m["expected_value"], rel_tol=1e-6, abs_tol=1e-6):
                failures.append(
                    f"sum(days.ev)!=month.ev ({as_of}/{month}): "
                    f"expected={m['expected_value']}, got={days_ev}"
                )

            for day in m["days"]:
                bdt = day["build_date"]
                cases += 1
                day_parts = day["built_value"] + day["likely_to_build_value"] + day["value_at_risk"]
                if not math.isclose(day["planned_value"], day_parts, rel_tol=1e-6, abs_tol=1e-6):
                    failures.append(
                        f"day planned!=built+likely+var ({as_of}/{month}/{bdt}): "
                        f"expected={day['planned_value']}, got={day_parts}"
                    )

                r_day = client.get(f"/api/days/{bdt}?as_of={as_of}&month={month}")
                assert r_day.status_code == 200
                day_body = r_day.json()

                cases += 1
                ord_ev_sum = sum(o["expected_value"] for o in day_body["orders"])
                if not math.isclose(ord_ev_sum, day_body["expected_value"], rel_tol=1e-6, abs_tol=1e-6):
                    failures.append(
                        f"day sum(orders.ev)!=day.ev ({as_of}/{month}/{bdt}): "
                        f"expected={day_body['expected_value']}, got={ord_ev_sum}"
                    )

            r_ords = client.get(f"/api/orders?as_of={as_of}&month={month}")
            assert r_ords.status_code == 200
            ords_list = r_ords.json()["orders"]
            cases += 1
            all_ords_ev = sum(o["expected_value"] for o in ords_list)
            if not math.isclose(all_ords_ev, m["expected_value"], rel_tol=1e-6, abs_tol=1e-6):
                failures.append(
                    f"sum(all orders.ev)!=month.ev ({as_of}/{month}): "
                    f"expected={m['expected_value']}, got={all_ords_ev}"
                )

            for o in ords_list:
                so_id = o["so_id"]
                r_ord = client.get(f"/api/orders/{so_id}?as_of={as_of}&month={month}")
                assert r_ord.status_code == 200
                ob = r_ord.json()
                cases += 1
                prod_ev = sum(p["expected_value"] for p in ob["products"])
                if not math.isclose(prod_ev, ob["expected_value"], rel_tol=1e-6, abs_tol=1e-6):
                    failures.append(
                        f"order sum(products.ev)!=order.ev ({as_of}/{month}/{so_id}): "
                        f"expected={ob['expected_value']}, got={prod_ev}"
                    )

    _record("I2 Rollups add up", cases, failures)


@pytest.mark.slow
def test_i3_chase_equals_whatif(client):
    failures: list[str] = []
    cases = 0

    for as_of, month in [("2026-12-15", "2026-12"), ("2026-11-01", "2026-11"), ("2026-12-15", "2027-01")]:
        r_chase = client.get(f"/api/chase?as_of={as_of}&month={month}&limit=500")
        assert r_chase.status_code == 200
        rows = r_chase.json()["rows"]

        for idx, row in enumerate(rows):
            cases += 1
            if row["value_gain"] < -1e-9:
                failures.append(
                    f"negative chase gain ({as_of}/{month}, {row['event']}): got={row['value_gain']}"
                )
            if idx > 0 and row["value_gain"] > rows[idx - 1]["value_gain"] + 1e-6:
                failures.append(
                    f"chase not sorted desc ({as_of}/{month}, rank {idx + 1}): "
                    f"prev={rows[idx - 1]['value_gain']}, curr={row['value_gain']}"
                )

            if row["kind"] in {"po", "balance", "qc"}:
                tom = (date.fromisoformat(as_of) + timedelta(days=1)).isoformat()
                r_wi = client.post(
                    "/api/whatif",
                    json={"as_of": as_of, "month": month, "overrides": {row["event"]: tom}},
                )
                assert r_wi.status_code == 200
                delta = r_wi.json()["value_delta"]
                cases += 1
                if abs(delta - row["value_gain"]) > 1.0:
                    failures.append(
                        f"chase!=whatif ({as_of}/{month}, {row['event']}, kind={row['kind']}): "
                        f"expected={row['value_gain']}, got={delta}"
                    )

    _record("I3 Chase equals what-if", cases, failures)


@pytest.mark.slow
def test_i4_whatif_never_hurts(client):
    failures: list[str] = []
    cases = 0

    as_of, month = "2026-12-15", "2026-12"
    r_opts = client.get(f"/api/whatif-options?as_of={as_of}&month={month}")
    assert r_opts.status_code == 200
    supplies = r_opts.json()["supplies"]
    tom = (date.fromisoformat(as_of) + timedelta(days=1)).isoformat()

    for sup in supplies:
        cases += 1
        r_wi = client.post(
            "/api/whatif",
            json={"as_of": as_of, "month": month, "overrides": {sup["id"]: tom}},
        )
        assert r_wi.status_code == 200
        body = r_wi.json()
        if body["after"]["readiness"] < body["before"]["readiness"] - 1e-12:
            failures.append(
                f"whatif reduced readiness ({as_of}/{month}, {sup['id']}): "
                f"before={body['before']['readiness']}, after={body['after']['readiness']}"
            )
        if body["after"]["expected_value"] < body["before"]["expected_value"] - 1e-6:
            failures.append(
                f"whatif reduced expected_value ({as_of}/{month}, {sup['id']}): "
                f"before={body['before']['expected_value']}, after={body['after']['expected_value']}"
            )

    _record("I4 What-if never hurts", cases, failures)


def test_i5_determinism(client):
    failures: list[str] = []
    cases = 0

    endpoints = [
        "/api/months?as_of=2026-12-15",
        "/api/month?as_of=2026-12-15&month=2026-12",
        "/api/orders?as_of=2026-12-15&month=2026-12",
        "/api/orders/SO-168?as_of=2026-12-15&month=2026-12",
        "/api/orders/SO-144/products/HB-4B-GB?as_of=2026-11-01&month=2026-11",
        "/api/days/2026-12-16?as_of=2026-12-15&month=2026-12",
        "/api/chase?as_of=2026-12-15&month=2026-12",
        "/api/whatif-options?as_of=2026-12-15&month=2026-12",
        "/api/backtest?as_of=2026-11-01&month=2026-11",
        "/api/backtest/cutoffs",
        "/api/data-issues?as_of=2026-12-15&month=2026-12",
        "/api/inbox?as_of=2026-12-15&month=2026-12",
    ]
    for url in endpoints:
        cases += 1
        r1 = client.get(url)
        r2 = client.get(url)
        if r1.status_code != 200 or r2.status_code != 200 or r1.content != r2.content:
            failures.append(f"non-identical repeat response for {url}")

    pair_paths = [
        "/api/month",
        "/api/orders",
        "/api/chase",
        "/api/inbox",
        "/api/data-issues",
    ]
    for path in pair_paths:
        cases += 1
        r_a1 = client.get(f"{path}?as_of=2026-11-01&month=2026-11")
        _ = client.get(f"{path}?as_of=2026-12-15&month=2026-12")
        r_a2 = client.get(f"{path}?as_of=2026-11-01&month=2026-11")
        if r_a1.content != r_a2.content:
            failures.append(f"A, B, A mismatch on {path} for A=2026-11-01/2026-11")

    _record("I5 Determinism", cases, failures)


def test_i6_built_never_decreases(client):
    failures: list[str] = []
    cases = 0

    series = [
        ("2026-12", ["2026-12-01", "2026-12-08", "2026-12-15"]),
        ("2026-11", ["2026-11-01", "2026-11-08", "2026-11-15", "2026-11-22"]),
    ]
    for month, dates in series:
        prev_val = -1.0
        prev_qty = -1
        prev_dt = None
        for as_of in dates:
            r = client.get(f"/api/month?as_of={as_of}&month={month}")
            assert r.status_code == 200
            body = r.json()
            cases += 1
            if body["built_value"] < prev_val - 1e-6:
                failures.append(
                    f"built_value decreased for {month} ({prev_dt}->{as_of}): "
                    f"expected>={prev_val}, got={body['built_value']}"
                )
            if body["built_qty"] < prev_qty:
                failures.append(
                    f"built_qty decreased for {month} ({prev_dt}->{as_of}): "
                    f"expected>={prev_qty}, got={body['built_qty']}"
                )
            prev_val = body["built_value"]
            prev_qty = body["built_qty"]
            prev_dt = as_of

    _record("I6 Built never decreases", cases, failures)


def _perturb_tables(d: dict[str, pd.DataFrame], as_of: str, month: str) -> dict[str, pd.DataFrame]:
    out = {k: v.copy() for k, v in d.items()}
    day_after = pd.Timestamp(as_of) + pd.Timedelta(days=1)

    pol_with_dt = out["purchase_order_lines"].merge(
        out["purchase_orders"][["po_id", "created_at"]], on="po_id", how="left"
    )
    pol_open = pol_with_dt[pol_with_dt["created_at"] < pd.Timestamp(as_of)]
    pol_row = pol_open.iloc[0]

    rc_row = out["receipts"].iloc[[0]].copy()
    rc_row["receipt_id"] = "RC-PERTURB-999999"
    rc_row["po_line_id"] = pol_row["po_line_id"]
    rc_row["gate_date"] = day_after
    rc_row["grn_date"] = day_after
    rc_row["qty"] = 1_000_000
    out["receipts"] = pd.concat([out["receipts"], rc_row], ignore_index=True)

    qc_row = out["quality_checks"].iloc[[0]].copy()
    qc_row["receipt_id"] = "RC-PERTURB-999999"
    qc_row["checked_at"] = day_after
    qc_row["qty_passed"] = 1_000_000
    qc_row["qty_rejected"] = 0
    out["quality_checks"] = pd.concat([out["quality_checks"], qc_row], ignore_index=True)

    plan_m, _, _ = select_plan(out["production_plan"], month)
    plan_row = plan_m.iloc[0]
    pa_row = out["production_actuals"].iloc[[0]].copy()
    pa_row["build_date"] = day_after
    pa_row["so_id"] = plan_row["so_id"]
    pa_row["fg_code"] = plan_row["fg_code"]
    pa_row["built_qty"] = 10_000
    out["production_actuals"] = pd.concat([out["production_actuals"], pa_row], ignore_index=True)

    inv_row = out["inventory_snapshots"].iloc[[0]].copy()
    inv_row["snapshot_date"] = day_after
    inv_row["rm_code"] = pol_row["rm_code"]
    inv_row["so_id"] = plan_row["so_id"]
    inv_row["qty_usable"] = 1_000_000
    out["inventory_snapshots"] = pd.concat([out["inventory_snapshots"], inv_row], ignore_index=True)

    return out


@pytest.mark.slow
def test_i7_no_lookahead_perturbation(d):
    specs = [
        ("2026-11-01", "2026-11", None, False),
        ("2026-11-08", "2026-11", None, False),
        ("2026-11-15", "2026-11", None, False),
        ("2026-11-22", "2026-11", None, False),
        ("2026-12-01", "2026-12", {"horizon_end": "2026-12-14", "plan_until": "2026-12-14"}, False),
        ("2026-12-08", "2026-12", {"horizon_end": "2026-12-14", "plan_until": "2026-12-14"}, False),
        ("2026-12-08", "2026-12", {"horizon_end": "2026-12-14", "plan_until": "2026-12-14"}, True),
    ]
    failures: list[str] = []
    cases = 0

    for as_of, month, params, filter_dec8 in specs:
        src = d
        if filter_dec8:
            src = dict(d)
            pp = d["production_plan"]
            src["production_plan"] = pp[
                (pp["build_date"].dt.to_period("M").astype(str) != "2026-12")
                | (pp["build_date"] >= pd.Timestamp("2026-12-08"))
            ].copy()
            act = d["production_actuals"]
            src["production_actuals"] = act[
                (act["build_date"].dt.to_period("M").astype(str) != "2026-12")
                | (act["build_date"] >= pd.Timestamp("2026-12-08"))
            ].copy()

        pert = _perturb_tables(src, as_of, month)
        eng_b, _, g_b, s_b = backtest(src, as_of, month, params=params)
        eng_p, _, g_p, s_p = backtest(pert, as_of, month, params=params)

        cases += 1
        label = f"{as_of}/{month}/dec8={filter_dec8}"
        if abs(eng_b.p["late_cover_rate"] - eng_p.p["late_cover_rate"]) > 1e-9:
            failures.append(
                f"late_cover_rate leaked ({label}): "
                f"expected={eng_b.p['late_cover_rate']}, got={eng_p.p['late_cover_rate']}"
            )
        if abs(float(s_b["pred_qty"]) - float(s_p["pred_qty"])) > 1e-9:
            failures.append(
                f"pred_qty leaked ({label}): expected={s_b['pred_qty']}, got={s_p['pred_qty']}"
            )
        if abs(float(s_b["pred_val"]) - float(s_p["pred_val"])) > 1e-9:
            failures.append(
                f"pred_val leaked ({label}): expected={s_b['pred_val']}, got={s_p['pred_val']}"
            )
        max_pair_diff = float((g_b["expected"] - g_p["expected"]).abs().max())
        if max_pair_diff > 1e-9:
            failures.append(f"pair expected qty leaked ({label}): max_diff={max_pair_diff}")

    _record("I7 No look-ahead perturbation", cases, failures)


def test_i8_inbox_counted_once(client):
    failures: list[str] = []
    cases = 0

    r = client.get("/api/inbox?as_of=2026-12-15&month=2026-12")
    assert r.status_code == 200
    body = r.json()
    rows = body["rows"]
    summary = body["summary"]
    total_var = summary["totals"]["value_at_risk"]

    cases += 1
    if len(rows) != 518:
        failures.append(f"inbox row count: expected=518, got={len(rows)}")

    df = pd.DataFrame(rows)
    distinct_orders = int(df["so_id"].nunique())
    cases += 1
    if distinct_orders != 46:
        failures.append(f"inbox distinct orders: expected=46, got={distinct_orders}")

    cases += 1
    stage_sum = sum(s["value_at_risk"] for s in summary["by_stage"])
    if not math.isclose(stage_sum, total_var, rel_tol=1e-6, abs_tol=1.0):
        failures.append(f"by_stage sum!=total: expected={total_var}, got={stage_sum}")

    cases += 1
    cust_sum = sum(c["value_at_risk"] for c in summary["by_customer"])
    if not math.isclose(cust_sum, total_var, rel_tol=1e-6, abs_tol=1.0):
        failures.append(f"by_customer sum!=total: expected={total_var}, got={cust_sum}")

    cases += 1
    owner_sum = sum(o["bottleneck_value_at_risk"] for o in summary["by_owner"])
    if not math.isclose(owner_sum, total_var, rel_tol=1e-6, abs_tol=1.0):
        failures.append(f"by_owner bottleneck sum!=total: expected={total_var}, got={owner_sum}")

    grp = df.groupby(["so_id", "fg_code", "build_date"])["value_at_risk"]
    cases += 1
    if int((grp.nunique() > 1).sum()) > 0:
        failures.append("inconsistent value_at_risk inside (so_id, fg_code, build_date) group")

    cases += 1
    direct_sum = float(grp.first().sum())
    if not math.isclose(direct_sum, total_var, rel_tol=1e-6, abs_tol=1.0):
        failures.append(f"direct group-by sum!=total: expected={total_var}, got={direct_sum}")

    _record("I8 Inbox counted once", cases, failures)


@pytest.mark.slow
def test_i9_api_sweep_latencies(client, d):
    start_dt = d["inventory_snapshots"]["snapshot_date"].min().date()
    end_dt = date(2026, 12, 15)
    all_days = [
        (start_dt + timedelta(days=i)).isoformat()
        for i in range((end_dt - start_dt).days + 1)
    ]

    app_main._clear_all_caches()
    t0 = time.perf_counter()
    timings: dict[str, list[float]] = {}
    failures: list[str] = []
    cases = 0

    def _call(name: str, url: str):
        nonlocal cases
        cases += 1
        t_start = time.perf_counter()
        resp = client.get(url)
        dt_ms = (time.perf_counter() - t_start) * 1000.0
        timings.setdefault(name, []).append(dt_ms)
        if resp.status_code != 200:
            failures.append(f"{name} {url} status={resp.status_code}")
            return None
        try:
            return resp.json()
        except Exception as exc:
            failures.append(f"{name} {url} invalid json: {exc}")
            return None

    po_df = d["purchase_orders"]
    vid0 = str(d["vendors"]["vendor_id"].iloc[0])

    # Run first date to gauge runtime and ensure 1-day sweep stays well under 10 minutes
    use_days = all_days
    _call("/api/health", "/api/health")
    _call("/api/meta", "/api/meta")
    _call("/api/backtest/cutoffs", "/api/backtest/cutoffs")

    for idx, as_of in enumerate(use_days):
        if idx == 5 and (time.perf_counter() - t0) * (len(all_days) / 5.0) > 480.0:
            use_days = all_days[::3]
            if use_days[-1] != end_dt.isoformat():
                use_days.append(end_dt.isoformat())
            break
        _call("/api/months", f"/api/months?as_of={as_of}")
        _call("/api/data-issues", f"/api/data-issues?as_of={as_of}&month=2026-12")
        _call("/api/inbox", f"/api/inbox?as_of={as_of}&month=2026-12")
        _call("/api/vendors/{vendor_id}", f"/api/vendors/{vid0}?as_of={as_of}&month=2026-12")

        po_before = po_df[po_df["created_at"] < pd.Timestamp(as_of)]
        if not po_before.empty:
            po0 = str(po_before["po_id"].iloc[0])
            _call("/api/pos/{po_id}", f"/api/pos/{po0}?as_of={as_of}&month=2026-12")

        for month in ALL_PLAN_MONTHS:
            _call("/api/score", f"/api/score?as_of={as_of}&month={month}")
            m_data = _call("/api/month", f"/api/month?as_of={as_of}&month={month}")
            _call("/api/orders", f"/api/orders?as_of={as_of}&month={month}")
            _call("/api/chase", f"/api/chase?as_of={as_of}&month={month}")
            _call("/api/whatif-options", f"/api/whatif-options?as_of={as_of}&month={month}")
            if month != "2027-01":
                _call("/api/backtest", f"/api/backtest?as_of={as_of}&month={month}")

            if m_data and m_data.get("days"):
                d0 = m_data["days"][0]["build_date"]
                day_data = _call("/api/days/{date}", f"/api/days/{d0}?as_of={as_of}&month={month}")
                if day_data and day_data.get("orders"):
                    ord0 = day_data["orders"][0]
                    so0 = ord0["so_id"]
                    _call("/api/orders/{so_id}", f"/api/orders/{so0}?as_of={as_of}&month={month}")
                    if ord0.get("lines"):
                        fg0 = ord0["lines"][0]["fg_code"]
                        _call(
                            "/api/orders/{so_id}/products/{fg_code}",
                            f"/api/orders/{so0}/products/{fg0}?as_of={as_of}&month={month}",
                        )

    if len(use_days) < len(all_days):
        # Continue remaining strided dates if down-sampled
        seen = set(all_days[:5])
        for as_of in use_days:
            if as_of in seen:
                continue
            _call("/api/months", f"/api/months?as_of={as_of}")
            _call("/api/data-issues", f"/api/data-issues?as_of={as_of}&month=2026-12")
            _call("/api/inbox", f"/api/inbox?as_of={as_of}&month=2026-12")
            _call("/api/vendors/{vendor_id}", f"/api/vendors/{vid0}?as_of={as_of}&month=2026-12")
            po_before = po_df[po_df["created_at"] < pd.Timestamp(as_of)]
            if not po_before.empty:
                po0 = str(po_before["po_id"].iloc[0])
                _call("/api/pos/{po_id}", f"/api/pos/{po0}?as_of={as_of}&month=2026-12")
            for month in ALL_PLAN_MONTHS:
                _call("/api/score", f"/api/score?as_of={as_of}&month={month}")
                m_data = _call("/api/month", f"/api/month?as_of={as_of}&month={month}")
                _call("/api/orders", f"/api/orders?as_of={as_of}&month={month}")
                _call("/api/chase", f"/api/chase?as_of={as_of}&month={month}")
                _call("/api/whatif-options", f"/api/whatif-options?as_of={as_of}&month={month}")
                if month != "2027-01":
                    _call("/api/backtest", f"/api/backtest?as_of={as_of}&month={month}")
                if m_data and m_data.get("days"):
                    d0 = m_data["days"][0]["build_date"]
                    day_data = _call("/api/days/{date}", f"/api/days/{d0}?as_of={as_of}&month={month}")
                    if day_data and day_data.get("orders"):
                        ord0 = day_data["orders"][0]
                        so0 = ord0["so_id"]
                        _call("/api/orders/{so_id}", f"/api/orders/{so0}?as_of={as_of}&month={month}")
                        if ord0.get("lines"):
                            fg0 = ord0["lines"][0]["fg_code"]
                            _call(
                                "/api/orders/{so_id}/products/{fg_code}",
                                f"/api/orders/{so0}/products/{fg0}?as_of={as_of}&month={month}",
                            )

    print(f"\n[I9 SWEEP] days={len(use_days)} total_requests={cases} total_s={time.perf_counter() - t0:.2f}")
    print("endpoint | count | p50_ms | p95_ms")
    for ep, vals in sorted(timings.items()):
        p50 = float(np.percentile(vals, 50))
        p95 = float(np.percentile(vals, 95))
        print(f"{ep} | {len(vals)} | {p50:.2f} | {p95:.2f}")

    _record("I9 API sweep", cases, failures)


def test_i10_invalid_inputs(client):
    bad_requests = [
        ("GET", "/api/month?as_of=2026-10-01&month=2026-12", None),
        ("GET", "/api/months?as_of=2026-10-04", None),
        ("GET", "/api/orders?as_of=2026-10-01&month=2026-12", None),
        ("GET", "/api/chase?as_of=2026-10-01&month=2026-12", None),
        ("GET", "/api/backtest?as_of=2026-10-01&month=2026-11", None),
        ("GET", "/api/inbox?as_of=2026-10-01&month=2026-12", None),
        ("GET", "/api/data-issues?as_of=2026-10-01&month=2026-12", None),
        ("GET", "/api/month?as_of=2026-12-15&month=2028-05", None),
        ("GET", "/api/month?as_of=2026-12-15&month=2026-09", None),
        ("GET", "/api/month?as_of=not-a-date&month=2026-12", None),
        ("GET", "/api/month?as_of=2026-02-30&month=2026-12", None),
        ("GET", "/api/month?as_of=2026-12-15&month=2026-13", None),
        ("GET", "/api/month?as_of=2026-12-15&month=bad", None),
        ("GET", "/api/days/2026-12-06?as_of=2026-12-15&month=2026-12", None),
        ("GET", "/api/days/bad-date?as_of=2026-12-15&month=2026-12", None),
        ("GET", "/api/orders/SO-UNKNOWN?as_of=2026-12-15&month=2026-12", None),
        ("GET", "/api/orders/SO-168/products/FG-UNKNOWN?as_of=2026-12-15&month=2026-12", None),
        ("GET", "/api/pos/PO-UNKNOWN?as_of=2026-12-15&month=2026-12", None),
        ("GET", "/api/vendors/V-UNKNOWN?as_of=2026-12-15&month=2026-12", None),
        (
            "POST",
            "/api/whatif",
            {"as_of": "2026-12-15", "month": "2026-12", "overrides": {"PO-UNKNOWN": "2026-12-16"}},
        ),
        (
            "POST",
            "/api/whatif",
            {"as_of": "2026-10-01", "month": "2026-12", "overrides": {}},
        ),
    ]

    failures: list[str] = []
    for method, url, payload in bad_requests:
        resp = client.get(url) if method == "GET" else client.post(url, json=payload)
        if not (400 <= resp.status_code < 500):
            failures.append(f"{method} {url}: expected 4xx, got={resp.status_code}")
            continue
        try:
            body = resp.json()
        except Exception as exc:
            failures.append(f"{method} {url}: non-JSON error body ({exc})")
            continue
        if not isinstance(body, dict) or "detail" not in body:
            failures.append(f"{method} {url}: missing 'detail' in error JSON {body!r}")

    _record("I10 Invalid input", len(bad_requests), failures)
