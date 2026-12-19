from collections import defaultdict
from contextlib import asynccontextmanager
import copy
from datetime import date
from functools import lru_cache
import logging
import os
import re
import sys
import threading
import time

from fastapi import FastAPI, HTTPException, Query
import numpy as np
import pandas as pd
from pydantic import BaseModel, Field

from app.data_issues import compute_data_issues
from app.db import get_engine
from app.engine import (
    Engine,
    backtest,
    cached_fit_late_cover,
    compute_day_flags,
    enriched_chase_rows,
    load_db,
    product_parts,
    rollup,
    select_plan,
)
from app.inbox import build_inbox_payload

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
MONTH_RE = re.compile(r"^\d{4}-\d{2}$")
LOGGER = logging.getLogger("uvicorn.error")
_CUTOFFS_LOCK = threading.Lock()
_BACKTEST_LOCK = threading.Lock()

_DATA: dict[str, pd.DataFrame] = {}


class WhatIfRequest(BaseModel):
    as_of: str = "2026-12-15"
    month: str = "2026-12"
    overrides: dict[str, str] = Field(default_factory=dict)


def _validate_date_str(val: str, field_name: str = "as_of") -> str:
    if not DATE_RE.match(val):
        raise HTTPException(
            status_code=400,
            detail=f"Invalid {field_name} date '{val}'; expected YYYY-MM-DD",
        )
    try:
        date.fromisoformat(val)
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid calendar date '{val}' for {field_name}",
        ) from exc
    return val


def _validate_month(month: str) -> str:
    if not MONTH_RE.match(month):
        raise HTTPException(status_code=400, detail=f"Invalid month '{month}'; expected YYYY-MM")
    mm = int(month[5:7])
    if mm < 1 or mm > 12:
        raise HTTPException(status_code=400, detail=f"Invalid month '{month}'; expected YYYY-MM")
    return month


def _check_min_snapshot(as_of: str) -> None:
    min_snap = _DATA["inventory_snapshots"]["snapshot_date"].min()
    if pd.Timestamp(as_of) < min_snap:
        raise ValueError(
            f"as_of date {as_of} precedes earliest inventory snapshot ({min_snap.strftime('%Y-%m-%d')})"
        )


@lru_cache(maxsize=64)
def _run_engine(
    as_of: str,
    month: str,
    params_items: frozenset[tuple[str, object]] = frozenset(),
    overrides_items: frozenset[tuple[str, str]] = frozenset(),
):
    _check_min_snapshot(as_of)
    params = dict(params_items) if params_items else None
    overrides = dict(overrides_items) if overrides_items else None
    eng = Engine(_DATA, as_of, params=params, overrides=overrides)
    df, excluded = eng.score_month(month)
    return eng, df, excluded


@lru_cache(maxsize=32)
def _get_day_flags(as_of: str, month: str) -> dict[str, str]:
    _, df_m, _ = _run_engine(as_of, month)
    _, df_d, _ = _run_engine(as_of, month, frozenset([("horizon", "build_date")]))
    return compute_day_flags(df_m, df_d, as_of=as_of)


@lru_cache(maxsize=32)
def _get_chase_rows(as_of: str, month: str) -> list[dict]:
    eng, df_m, _ = _run_engine(as_of, month)
    return enriched_chase_rows(eng, df_m, month)


@lru_cache(maxsize=16)
def _get_inbox(as_of: str) -> dict:
    _check_min_snapshot(as_of)
    eng = Engine(_DATA, as_of)
    return build_inbox_payload(_DATA, eng)


@lru_cache(maxsize=16)
def _get_data_issues(as_of: str) -> list[dict]:
    _check_min_snapshot(as_of)
    eng = Engine(_DATA, as_of)
    return compute_data_issues(_DATA, eng)


def _clear_all_caches() -> None:
    _run_engine.cache_clear()
    _get_day_flags.cache_clear()
    _get_chase_rows.cache_clear()
    _get_inbox.cache_clear()
    _get_data_issues.cache_clear()
    _get_backtest_payload_cached.cache_clear()
    _get_backtest_cutoffs_cached.cache_clear()
    _cached_months_payload.cache_clear()
    _cached_month_payload.cache_clear()


def _build_context(eng: Engine, as_of: str, month: str) -> dict:
    fit = cached_fit_late_cover(_DATA, as_of)
    return {
        "as_of": as_of,
        "month": month,
        "plan_version": str(eng.plan_version),
        "plan_status": str(eng.plan_status),
        "snapshot_used": eng.snapshot_used.strftime("%Y-%m-%d"),
        "late_cover_rate": float(eng.p["late_cover_rate"]),
        "fitted_on": list(fit["fitted_on"]),
    }


def _product_names() -> dict[str, str]:
    return dict(zip(_DATA["products"]["product_code"], _DATA["products"]["name"], strict=True))


def _customer_names() -> dict[str, str]:
    return dict(zip(_DATA["customers"]["customer_id"], _DATA["customers"]["name"], strict=True))


def _serialize_rollup_row(row) -> dict:
    return {
        "planned_qty": int(row["planned_qty"]),
        "built_qty": int(row["built_qty"]),
        "expected_qty": float(row["expected_qty"]),
        "planned_value": float(row["planned_value"]),
        "built_value": float(row["built_value"]),
        "likely_to_build_value": float(row["likely_to_build_value"]),
        "expected_value": float(row["expected_value"]),
        "value_at_risk": float(row["value_at_risk"]),
        "readiness": float(row["readiness"]),
    }


def _score_or_400(
    as_of: str,
    month: str,
    params_items: frozenset[tuple[str, object]] = frozenset(),
    overrides_items: frozenset[tuple[str, str]] = frozenset(),
):
    try:
        return _run_engine(as_of, month, params_items, overrides_items)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


def _warm_default_views(stop_event: threading.Event | None = None) -> None:
    t0 = time.perf_counter()
    try:
        steps = [
            lambda: _cached_month_payload("2026-12-15", "2026-12"),
            lambda: _cached_months_payload("2026-12-15", "2026-12"),
            lambda: _get_backtest_cutoffs(),
            lambda: _get_backtest_payload("2026-11-01", "2026-11", None, None, None),
            lambda: _get_backtest_payload("2026-12-01", "2026-12", "2026-12-14", "2026-12-14", None),
            lambda: _run_engine("2026-12-15", "2027-01"),
            lambda: _run_engine("2026-11-01", "2026-11"),
            lambda: _run_engine(
                "2026-12-01",
                "2026-12",
                frozenset([("horizon_end", "2026-12-14"), ("plan_until", "2026-12-14")]),
            ),
        ]
        for fn in steps:
            if stop_event is not None and stop_event.is_set():
                return
            fn()
        LOGGER.info("Background cache warm-up completed in %.2fs", time.perf_counter() - t0)
    except Exception:
        LOGGER.exception("Background cache warm-up failed")


@asynccontextmanager
async def lifespan(app: FastAPI):
    global _DATA
    if os.environ.get("DATABASE_URL") or not _DATA:
        try:
            _DATA = load_db(get_engine())
        except Exception:
            print(
                "data/ not found or database not seeded. Put the pack's data folder at ./data (see README)",
                file=sys.stderr,
            )
            sys.exit(1)
    _clear_all_caches()

    stop_event = threading.Event()
    warm_thread = threading.Thread(
        target=_warm_default_views,
        args=(stop_event,),
        name="cache-warmup",
        daemon=True,
    )
    warm_thread.start()
    try:
        yield
    finally:
        stop_event.set()
        _clear_all_caches()


app = FastAPI(title="Destila Plan Readiness API", lifespan=lifespan)


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "tables": {name: int(len(df)) for name, df in sorted(_DATA.items())},
    }


@app.get("/api/score")
def get_score(
    as_of: str = Query(default="2026-12-15"),
    month: str = Query(default="2026-12"),
):
    as_of = _validate_date_str(as_of, "as_of")
    month = _validate_month(month)
    eng, df, excluded = _score_or_400(as_of, month)
    m_row = rollup(df, "month").iloc[0]
    return {
        "as_of": as_of,
        "month": month,
        "plan_version": str(eng.plan_version),
        "plan_status": str(eng.plan_status),
        "snapshot_used": eng.snapshot_used.strftime("%Y-%m-%d"),
        "planned_value": float(m_row["planned_value"]),
        "expected_value": float(m_row["expected_value"]),
        "value_at_risk": float(m_row["value_at_risk"]),
        "readiness": float(m_row["readiness"]),
        "planned_qty": int(m_row["planned_qty"]),
        "expected_qty": float(m_row["expected_qty"]),
        "built_qty": int(m_row["built_qty"]),
        "excluded_cancelled_lines": int(len(excluded)),
    }


def _closed_month_actual_summary(as_of: str, target_month: str) -> dict:
    pp = _DATA["production_plan"]
    plan, plan_version, plan_status = select_plan(pp, target_month)
    cancelled = set(_DATA["sales_orders"][_DATA["sales_orders"]["status"] == "cancelled"]["so_id"])
    plan = plan[~plan["so_id"].isin(cancelled)].sort_values(["build_date", "plan_line_id"]).copy()

    price_map = _DATA["sales_order_lines"].groupby(["so_id", "fg_code"])["unit_price"].mean()
    fg_med = _DATA["sales_order_lines"].groupby("fg_code")["unit_price"].median()
    plan["price"] = [price_map.get((s, f), fg_med.get(f)) for s, f in zip(plan["so_id"], plan["fg_code"], strict=True)]

    t = pd.Timestamp(as_of)
    act = _DATA["production_actuals"]
    act_m = act[(act["build_date"] < t) & (act["build_date"].dt.to_period("M").astype(str) == target_month)]
    built_map = act_m.groupby(["so_id", "fg_code"])["built_qty"].sum().to_dict()

    left = dict(built_map)
    takes = []
    for r in plan.itertuples():
        k = (r.so_id, r.fg_code)
        take = min(left.get(k, 0), r.planned_qty)
        left[k] = left.get(k, 0) - take
        takes.append(take)

    plan["built_qty"] = takes
    plan["expected_qty"] = plan["built_qty"].astype(float)
    m_row = rollup(plan, "month").iloc[0]
    return {
        "month": target_month,
        "plan_version": str(plan_version),
        "plan_status": str(plan_status),
        "is_past": True,
        **_serialize_rollup_row(m_row),
    }


@lru_cache(maxsize=32)
def _cached_months_payload(as_of: str, month: str) -> dict:
    ctx_eng, _, _ = _score_or_400(as_of, month)
    context = _build_context(ctx_eng, as_of, month)

    t = pd.Timestamp(as_of)
    all_months = sorted(
        _DATA["production_plan"]["build_date"].dt.to_period("M").astype(str).unique()
    )
    rows = []
    for m in all_months:
        m_end = pd.Period(m, freq="M").end_time.normalize()
        if m_end < t:
            rows.append(_closed_month_actual_summary(as_of, m))
        else:
            eng_m, df_m, _ = _score_or_400(as_of, m)
            m_row = rollup(df_m, "month").iloc[0]
            rows.append(
                {
                    "month": m,
                    "plan_version": str(eng_m.plan_version),
                    "plan_status": str(eng_m.plan_status),
                    "is_past": False,
                    **_serialize_rollup_row(m_row),
                }
            )

    return {"context": context, "months": rows}


@app.get("/api/months")
def get_months(
    as_of: str = Query(default="2026-12-15"),
    month: str = Query(default="2026-12"),
):
    as_of = _validate_date_str(as_of, "as_of")
    month = _validate_month(month)
    return _cached_months_payload(as_of, month)


@lru_cache(maxsize=32)
def _cached_month_payload(as_of: str, month: str) -> dict:
    eng, df, excluded = _score_or_400(as_of, month)
    context = _build_context(eng, as_of, month)

    m_row = rollup(df, "month").iloc[0]
    d_df = rollup(df, "day")
    days_out = []
    for _, r in d_df.iterrows():
        days_out.append(
            {
                "build_date": r["build_date"].strftime("%Y-%m-%d"),
                **_serialize_rollup_row(r),
            }
        )

    lost = {
        "Waiting on supply": 0.0,
        "No PO yet": 0.0,
        "BOM not approved": 0.0,
    }
    for r in df.itertuples():
        price = float(r.price)
        for units, _, p, reason in r.segments:
            loss = float(units) * price * (1.0 - float(p))
            if loss <= 0:
                continue
            if reason.startswith("BOM not approved"):
                lost["BOM not approved"] += loss
            elif reason.startswith("No PO yet"):
                lost["No PO yet"] += loss
            else:
                lost["Waiting on supply"] += loss

    excluded_out = [
        {
            "plan_line_id": str(r.plan_line_id),
            "build_date": r.build_date.strftime("%Y-%m-%d"),
            "so_id": str(r.so_id),
            "fg_code": str(r.fg_code),
            "planned_qty": int(r.planned_qty),
        }
        for r in excluded.itertuples()
    ]

    top_actions = _get_chase_rows(as_of, month)[:5]

    return {
        "context": context,
        **_serialize_rollup_row(m_row),
        "excluded_cancelled_lines": excluded_out,
        "days": days_out,
        "lost_by_reason": lost,
        "top_actions": top_actions,
    }


@app.get("/api/month")
def get_month(
    as_of: str = Query(default="2026-12-15"),
    month: str = Query(default="2026-12"),
):
    as_of = _validate_date_str(as_of, "as_of")
    month = _validate_month(month)
    return _cached_month_payload(as_of, month)


@app.get("/api/days/{day_date}")
def get_day(
    day_date: str,
    as_of: str = Query(default="2026-12-15"),
    month: str | None = Query(default=None),
):
    day_date = _validate_date_str(day_date, "date")
    as_of = _validate_date_str(as_of, "as_of")
    target_month = _validate_month(month if month is not None else day_date[:7])

    eng, df, _ = _score_or_400(as_of, target_month)
    target_ts = pd.Timestamp(day_date)
    day_df = df[df["build_date"] == target_ts]
    if day_df.empty:
        raise HTTPException(status_code=404, detail=f"No planned lines on {day_date} in {target_month}")

    context = _build_context(eng, as_of, target_month)
    day_flags = _get_day_flags(as_of, target_month)
    prod_names = _product_names()
    cust_names = _customer_names()
    so_table = _DATA["sales_orders"].set_index("so_id")

    day_totals = _serialize_rollup_row(rollup(day_df, "month").iloc[0])
    ord_roll = rollup(day_df, "order")

    orders_out = []
    for _, orow in ord_roll.iterrows():
        so_id = str(orow["so_id"])
        cid = str(so_table.loc[so_id, "customer_id"]) if so_id in so_table.index else ""
        due = (
            so_table.loc[so_id, "due_date"].strftime("%Y-%m-%d")
            if so_id in so_table.index
            else None
        )
        olines = day_df[day_df["so_id"] == so_id]
        lines_out = []
        for lr in olines.itertuples():
            pv = float(lr.planned_qty * lr.price)
            ev = float(lr.expected_qty * lr.price)
            rd = float(ev / pv) if pv > 0 else 0.0
            lines_out.append(
                {
                    "plan_line_id": str(lr.plan_line_id),
                    "fg_code": str(lr.fg_code),
                    "fg_name": str(prod_names.get(lr.fg_code, lr.fg_code)),
                    "planned": int(lr.planned_qty),
                    "built": int(lr.built_qty),
                    "expected": float(lr.expected_qty),
                    "planned_qty": int(lr.planned_qty),
                    "built_qty": int(lr.built_qty),
                    "expected_qty": float(lr.expected_qty),
                    "price": float(lr.price),
                    "price_missing": bool(lr.price_missing),
                    "planned_value": pv,
                    "expected_value": ev,
                    "value_at_risk": float(pv - ev),
                    "readiness": rd,
                    "day_flag": day_flags[lr.plan_line_id],
                }
            )
        orders_out.append(
            {
                "so_id": so_id,
                "customer_id": cid,
                "customer_name": str(cust_names.get(cid, cid)),
                "due_date": due,
                **_serialize_rollup_row(orow),
                "lines": lines_out,
            }
        )

    return {
        "context": context,
        "date": day_date,
        **day_totals,
        "orders": orders_out,
    }


@app.get("/api/meta")
def get_meta():
    pp = _DATA["production_plan"]
    months_out = []
    for m in sorted(pp["build_date"].dt.to_period("M").astype(str).unique()):
        _, version, status = select_plan(pp, m)
        months_out.append(
            {
                "month": m,
                "version": str(version),
                "status": str(status),
                "plan_version": str(version),
                "plan_status": str(status),
            }
        )
    snaps = {d.strftime("%Y-%m-%d") for d in _DATA["inventory_snapshots"]["snapshot_date"].unique()}
    snaps |= {"2026-11-01", "2026-12-01", "2026-12-15"}
    people = [
        {
            "id": str(r.person_id),
            "person_id": str(r.person_id),
            "name": str(r.name),
            "role": str(r.role),
        }
        for r in _DATA["people"].itertuples()
    ]
    return {
        "months": months_out,
        "as_of_options": sorted(snaps),
        "default_as_of": "2026-12-15",
        "default_month": "2026-12",
        "people": people,
    }


FLAG_SEVERITY = {
    "Built": 0,
    "On track": 1,
    "At risk": 2,
    "Behind plan": 3,
    "Unlikely on the day": 4,
}


@app.get("/api/orders")
def list_orders(
    as_of: str = Query(default="2026-12-15"),
    month: str = Query(default="2026-12"),
):
    as_of = _validate_date_str(as_of, "as_of")
    month = _validate_month(month)
    eng, df, _ = _score_or_400(as_of, month)
    flags = _get_day_flags(as_of, month)
    cust = _customer_names()
    so_table = _DATA["sales_orders"].set_index("so_id")
    rows = []
    for _, orow in rollup(df, "order").iterrows():
        so_id = str(orow["so_id"])
        lines = df[df["so_id"] == so_id]
        line_flags = [flags[lid] for lid in lines["plan_line_id"]]
        total_lines = len(line_flags)
        behind_lines = sum(1 for f in line_flags if f == "Behind plan")
        unlikely_lines = sum(1 for f in line_flags if f == "Unlikely on the day")
        at_risk_lines = sum(1 for f in line_flags if f == "At risk")
        worst = max(line_flags, key=lambda f: FLAG_SEVERITY[f])
        line_unit = "line" if total_lines == 1 else "lines"
        if behind_lines > 0:
            status_summary = f"{behind_lines} of {total_lines} {line_unit} behind plan"
        elif unlikely_lines > 0:
            status_summary = f"{unlikely_lines} of {total_lines} {line_unit} unlikely"
        elif at_risk_lines > 0:
            status_summary = f"{at_risk_lines} of {total_lines} {line_unit} at risk"
        else:
            status_summary = "On track"
        cid = str(so_table.loc[so_id, "customer_id"]) if so_id in so_table.index else ""
        due = so_table.loc[so_id, "due_date"].strftime("%Y-%m-%d") if so_id in so_table.index else None
        rows.append(
            {
                "so_id": so_id,
                "customer_name": str(cust.get(cid, cid)),
                "due_date": due,
                **_serialize_rollup_row(orow),
                "products": int(lines["fg_code"].nunique()),
                "total_lines": total_lines,
                "behind_lines": behind_lines,
                "unlikely_lines": unlikely_lines,
                "at_risk_lines": at_risk_lines,
                "worst_day_flag": worst,
                "day_status_summary": status_summary,
            }
        )
    rows.sort(key=lambda r: -r["value_at_risk"])
    return {"context": _build_context(eng, as_of, month), "orders": rows}


@app.get("/api/orders/{so_id}")
def get_order(
    so_id: str,
    as_of: str = Query(default="2026-12-15"),
    month: str = Query(default="2026-12"),
):
    as_of = _validate_date_str(as_of, "as_of")
    month = _validate_month(month)
    eng, df, excluded = _score_or_400(as_of, month)

    so_df = _DATA["sales_orders"]
    so_match = so_df[so_df["so_id"] == so_id]
    if so_match.empty:
        raise HTTPException(status_code=404, detail=f"Sales order '{so_id}' not found")

    srow = so_match.iloc[0]
    cust_names = _customer_names()
    prod_names = _product_names()
    sol_sub = _DATA["sales_order_lines"][_DATA["sales_order_lines"]["so_id"] == so_id]
    order_value = float((sol_sub["qty"] * sol_sub["unit_price"]).sum())

    cid = str(srow["customer_id"])
    header = {
        "so_id": so_id,
        "customer_id": cid,
        "customer_name": str(cust_names.get(cid, cid)),
        "due_date": srow["due_date"].strftime("%Y-%m-%d"),
        "created_at": srow["created_at"].strftime("%Y-%m-%d %H:%M"),
        "status": str(srow["status"]),
        "order_value": order_value,
        "due_before_created": bool(srow["due_date"] < srow["created_at"].normalize()),
    }

    context = _build_context(eng, as_of, month)
    ord_lines = df[df["so_id"] == so_id]
    if ord_lines.empty:
        empty_rollup = {
            "planned_qty": 0,
            "built_qty": 0,
            "expected_qty": 0.0,
            "planned_value": 0.0,
            "built_value": 0.0,
            "likely_to_build_value": 0.0,
            "expected_value": 0.0,
            "value_at_risk": 0.0,
            "readiness": 0.0,
        }
        exc_sub = excluded[excluded["so_id"] == so_id]
        return {
            "context": context,
            "header": header,
            **empty_rollup,
            "excluded_cancelled_lines": int(len(exc_sub)),
            "products": [],
        }

    day_flags = _get_day_flags(as_of, month)
    ord_rollup = _serialize_rollup_row(rollup(ord_lines, "order").iloc[0])
    prod_roll = rollup(ord_lines, "product")

    products_out = []
    for _, prow in prod_roll.iterrows():
        fg = str(prow["fg_code"])
        plines = ord_lines[ord_lines["fg_code"] == fg]
        p_flags = [day_flags[lid] for lid in plines["plan_line_id"]]
        pmiss = bool(plines["price_missing"].any())
        products_out.append(
            {
                "so_id": so_id,
                "fg_code": fg,
                "fg_name": str(prod_names.get(fg, fg)),
                "price_missing": pmiss,
                "day_flags": p_flags,
                **_serialize_rollup_row(prow),
            }
        )

    return {
        "context": context,
        "header": header,
        **ord_rollup,
        "products": products_out,
    }


@app.get("/api/orders/{so_id}/products/{fg_code}")
def get_order_product(
    so_id: str,
    fg_code: str,
    as_of: str = Query(default="2026-12-15"),
    month: str = Query(default="2026-12"),
):
    as_of = _validate_date_str(as_of, "as_of")
    month = _validate_month(month)
    eng, df, _ = _score_or_400(as_of, month)

    pair_df = df[(df["so_id"] == so_id) & (df["fg_code"] == fg_code)]
    if pair_df.empty:
        raise HTTPException(
            status_code=404,
            detail=f"Order-product pair '{so_id}/{fg_code}' not found in {month} plan",
        )

    context = _build_context(eng, as_of, month)
    day_flags = _get_day_flags(as_of, month)
    prod_names = _product_names()
    cust_names = _customer_names()

    so_match = _DATA["sales_orders"][_DATA["sales_orders"]["so_id"] == so_id]
    cid = str(so_match.iloc[0]["customer_id"]) if not so_match.empty else ""

    pair_rollup = _serialize_rollup_row(rollup(pair_df, "product").iloc[0])

    lines_out = []
    for lr in pair_df.itertuples():
        pv = float(lr.planned_qty * lr.price)
        ev = float(lr.expected_qty * lr.price)
        rd = float(ev / pv) if pv > 0 else 0.0
        lines_out.append(
            {
                "plan_line_id": str(lr.plan_line_id),
                "build_date": lr.build_date.strftime("%Y-%m-%d"),
                "planned_qty": int(lr.planned_qty),
                "built_qty": int(lr.built_qty),
                "expected_qty": float(lr.expected_qty),
                "planned_value": pv,
                "expected_value": ev,
                "value_at_risk": float(pv - ev),
                "readiness": rd,
                "day_flag": day_flags[lr.plan_line_id],
            }
        )

    parts_out = product_parts(eng, df, so_id, fg_code)

    target_pair = {"so_id": so_id, "fg_code": fg_code}
    all_chase = _get_chase_rows(as_of, month)
    blocking = [row for row in all_chase if target_pair in row["orders_affected"]]

    bom_fg = _DATA["bom"][_DATA["bom"]["fg_code"] == fg_code]
    bom_status = "pending" if (bom_fg["bom_status"] == "pending").any() else "approved"

    return {
        "context": context,
        "so_id": so_id,
        "customer_id": cid,
        "customer_name": str(cust_names.get(cid, cid)),
        "fg_code": fg_code,
        "fg_name": str(prod_names.get(fg_code, fg_code)),
        "bom_status": bom_status,
        "price": float(pair_df.iloc[0]["price"]),
        "price_missing": bool(pair_df["price_missing"].any()),
        **pair_rollup,
        "lines": lines_out,
        "parts": parts_out,
        "blocking": blocking,
    }


def _month_deadline(eng: Engine, month: str) -> pd.Timestamp:
    month_end = (
        pd.Timestamp(eng.p["horizon_end"])
        if eng.p["horizon_end"]
        else pd.Period(month).end_time.normalize()
    )
    return max(month_end - pd.Timedelta(days=int(eng.p["ready_buffer_days"])), eng.t)


@app.get("/api/pos/{po_id}")
def get_po(
    po_id: str,
    as_of: str = Query(default="2026-12-15"),
    month: str = Query(default="2026-12"),
):
    as_of = _validate_date_str(as_of, "as_of")
    month = _validate_month(month)
    eng, df, _ = _score_or_400(as_of, month)

    po_sub = eng.po[eng.po["po_id"] == po_id]
    if po_sub.empty:
        raise HTTPException(status_code=404, detail=f"Purchase order '{po_id}' not found as of {as_of}")

    prow = po_sub.iloc[0]
    vid = str(prow["vendor_id"])
    bid = str(prow["buyer_id"])

    vrow = _DATA["vendors"][_DATA["vendors"]["vendor_id"] == vid].iloc[0]
    brow = _DATA["people"][_DATA["people"]["person_id"] == bid]
    buyer_name = str(brow.iloc[0]["name"]) if not brow.empty else bid
    prod_names = _product_names()

    approved = bool(prow["approved"])
    if approved:
        approved_at_str = prow["approved_at"].strftime("%Y-%m-%d %H:%M")
        age_days = int((eng.t - prow["approved_at"].normalize()).days)
    else:
        approved_at_str = "not approved"
        age_days = int((eng.t - prow["created_at"].normalize()).days)

    v_pol_all = eng.pol[eng.pol["vendor_id"] == vid]
    v_rc_all = eng.rc[eng.rc["vendor_id"] == vid]
    med_prom_v = (
        float((v_pol_all["promised_date"] - v_pol_all["created_at"].dt.normalize()).dt.days.median())
        if not v_pol_all.empty
        else None
    )
    v_fgrn = v_rc_all.groupby("po_line_id")["grn_date"].min()
    v_deliv = v_pol_all[v_pol_all["po_line_id"].isin(v_fgrn.index)].copy()
    if not v_deliv.empty:
        v_deliv["fg"] = v_deliv["po_line_id"].map(v_fgrn)
        v_bdt = v_deliv["approved_at"].where(v_deliv["approved"], v_deliv["created_at"]).dt.normalize()
        med_act_v = float((v_deliv["fg"] - v_bdt).dt.days.median())
    else:
        med_act_v = None

    header = {
        "po_id": po_id,
        "so_id": str(prow["so_id"]),
        "currency": str(prow["currency"]),
        "vendor": {
            "vendor_id": vid,
            "name": str(vrow["name"]),
            "lane": str(vrow["lane"]),
            "country": str(vrow["country"]),
            "median_promised_lead_days": med_prom_v,
            "median_actual_lead_days": med_act_v,
        },
        "buyer_id": bid,
        "buyer_name": buyer_name,
        "created_at": prow["created_at"].strftime("%Y-%m-%d %H:%M"),
        "approved": approved,
        "approved_at": approved_at_str,
        "age_days": age_days,
    }

    deadline = _month_deadline(eng, month)
    pol_sub = eng.pol[eng.pol["po_id"] == po_id]
    rc_po = eng.rc[eng.rc["po_id"] == po_id].sort_values(["grn_date", "receipt_id"])

    po_events = {po_id}
    lines_out = []
    for lr in pol_sub.itertuples():
        got = rc_po[rc_po["po_line_id"] == lr.po_line_id]
        rec_qty = int(got["qty"].sum())
        ord_qty = int(lr.qty)
        if rec_qty >= ord_qty:
            p_arr = 1.0
        elif rec_qty > 0:
            row_dict = lr._asdict()
            row_dict["first_grn"] = got["grn_date"].min()
            bal_ev = f"{lr.po_line_id}#bal"
            po_events.add(bal_ev)
            p_arr = float(eng.p_event({"event": bal_ev, "kind": "balance", "row": row_dict}, deadline))
        else:
            p_arr = float(eng.p_event({"event": po_id, "kind": "po", "row": lr._asdict()}, deadline))

        lines_out.append(
            {
                "po_line_id": str(lr.po_line_id),
                "rm_code": str(lr.rm_code),
                "rm_name": str(prod_names.get(lr.rm_code, lr.rm_code)),
                "qty": ord_qty,
                "unit_price": float(lr.unit_price),
                "received": rec_qty,
                "promised_date": lr.promised_date.strftime("%Y-%m-%d"),
                "promised_label": "promised",
                "p_arrive_by_month_end": p_arr,
            }
        )

    receipts_out = []
    for rr in rc_po.itertuples():
        if pd.isna(rr.checked_at):
            po_events.add(str(rr.receipt_id))
        receipts_out.append(
            {
                "receipt_id": str(rr.receipt_id),
                "po_line_id": str(rr.po_line_id),
                "rm_code": str(rr.rm_code),
                "rm_name": str(prod_names.get(rr.rm_code, rr.rm_code)),
                "gate_date": None if pd.isna(rr.gate_date) else rr.gate_date.strftime("%Y-%m-%d"),
                "grn_date": rr.grn_date.strftime("%Y-%m-%d"),
                "qty": int(rr.qty),
                "qc_status": "in_qc" if pd.isna(rr.checked_at) else "checked",
                "checked_at": None if pd.isna(rr.checked_at) else rr.checked_at.strftime("%Y-%m-%d %H:%M"),
                "qty_passed": None if pd.isna(rr.qty_passed) else int(rr.qty_passed),
                "qty_rejected": None if pd.isna(rr.qty_rejected) else int(rr.qty_rejected),
                "checked_by": None if pd.isna(rr.checked_by) else str(rr.checked_by),
            }
        )

    stake_units: dict[tuple[str, str], float] = defaultdict(float)
    stake_val: dict[tuple[str, str], float] = defaultdict(float)
    for r in df.itertuples():
        for units, evs, _, _ in r.segments:
            if any(ev in po_events for ev in evs):
                pair = (str(r.so_id), str(r.fg_code))
                stake_units[pair] += float(units)
                stake_val[pair] += float(units) * float(r.price)

    depends_out = [
        {
            "so_id": s,
            "fg_code": f,
            "fg_name": str(prod_names.get(f, f)),
            "units_at_stake": float(u),
            "value_at_stake": float(stake_val[(s, f)]),
        }
        for (s, f), u in sorted(stake_units.items(), key=lambda kv: -stake_val[kv[0]])
    ]

    return {
        "context": _build_context(eng, as_of, month),
        "header": header,
        "lines": lines_out,
        "receipts": receipts_out,
        "depends": depends_out,
    }


@app.get("/api/vendors/{vendor_id}")
def get_vendor(
    vendor_id: str,
    as_of: str = Query(default="2026-12-15"),
    month: str = Query(default="2026-12"),
):
    as_of = _validate_date_str(as_of, "as_of")
    month = _validate_month(month)
    eng, _, _ = _score_or_400(as_of, month)

    v_match = _DATA["vendors"][_DATA["vendors"]["vendor_id"] == vendor_id]
    if v_match.empty:
        raise HTTPException(status_code=404, detail=f"Vendor '{vendor_id}' not found")
    vrow = v_match.iloc[0]

    v_pol = eng.pol[eng.pol["vendor_id"] == vendor_id].copy()
    v_rc = eng.rc[eng.rc["vendor_id"] == vendor_id]
    rec_by_line = v_rc.groupby("po_line_id")["qty"].sum()

    po_lines_count = int(len(v_pol))
    if po_lines_count > 0:
        v_pol["rec_qty"] = v_pol["po_line_id"].map(rec_by_line).fillna(0)
        total_ord = float(v_pol["qty"].sum())
        pct_received = (
            float(v_pol["rec_qty"].clip(upper=v_pol["qty"]).sum() / total_ord)
            if total_ord > 0
            else 0.0
        )
        prom_leads = (v_pol["promised_date"] - v_pol["created_at"].dt.normalize()).dt.days
        med_promised = float(prom_leads.median()) if not prom_leads.empty else None
    else:
        pct_received = 0.0
        med_promised = None

    first_grns = v_rc.groupby("po_line_id")["grn_date"].min()
    deliv_lines = v_pol[v_pol["po_line_id"].isin(first_grns.index)].copy()
    if not deliv_lines.empty:
        deliv_lines["first_grn"] = deliv_lines["po_line_id"].map(first_grns)
        base_dt = deliv_lines["approved_at"].where(
            deliv_lines["approved"], deliv_lines["created_at"]
        ).dt.normalize()
        act_leads = (deliv_lines["first_grn"] - base_dt).dt.days
        med_actual = float(act_leads.median())
    else:
        med_actual = None

    deadline = _month_deadline(eng, month)
    open_pos_out = []
    if po_lines_count > 0:
        open_lines = v_pol[v_pol["rec_qty"] < v_pol["qty"]]
        for pid, grp in open_lines.groupby("po_id", sort=False):
            r0 = grp.iloc[0]
            appr = bool(r0["approved"])
            age = (
                int((eng.t - r0["approved_at"].normalize()).days)
                if appr
                else int((eng.t - r0["created_at"].normalize()).days)
            )
            if (grp["rec_qty"] > 0).all() and len(grp) == 1:
                lid = str(r0["po_line_id"])
                row_d = r0.to_dict()
                row_d["first_grn"] = first_grns[lid]
                p_val = float(eng.p_event({"event": f"{lid}#bal", "kind": "balance", "row": row_d}, deadline))
            else:
                p_val = float(eng.p_event({"event": str(pid), "kind": "po", "row": r0.to_dict()}, deadline))
            open_pos_out.append(
                {
                    "id": str(pid),
                    "po_id": str(pid),
                    "so_id": str(r0["so_id"]),
                    "approved": appr,
                    "age": age,
                    "age_days": age,
                    "p": p_val,
                }
            )
        open_pos_out.sort(key=lambda x: (-x["age"], x["po_id"]))

    return {
        "context": _build_context(eng, as_of, month),
        "vendor_id": vendor_id,
        "name": str(vrow["name"]),
        "lane": str(vrow["lane"]),
        "country": str(vrow["country"]),
        "po_lines": po_lines_count,
        "pct_received": pct_received,
        "median_actual_lead_days": med_actual,
        "median_promised_lead_days": med_promised,
        "qc_yield": float(eng.yield_.get(vendor_id, 1.0)),
        "vendor_factor": float(eng.vendor_factor.get(vendor_id, 1.0)),
        "open_pos": open_pos_out,
    }


@app.get("/api/chase")
def get_chase(
    as_of: str = Query(default="2026-12-15"),
    month: str = Query(default="2026-12"),
    limit: int = Query(default=50, ge=1, le=500),
    kind: str = Query(default=""),
    owner: str = Query(default=""),
):
    as_of = _validate_date_str(as_of, "as_of")
    month = _validate_month(month)
    eng, _, _ = _score_or_400(as_of, month)
    rows = _get_chase_rows(as_of, month)

    filtered = rows
    if kind:
        filtered = [r for r in filtered if r["kind"] == kind]
    if owner:
        q = owner.strip().lower()
        filtered = [
            r
            for r in filtered
            if r["owner"]["person_id"].lower() == q or r["owner"]["name"].lower() == q
        ]

    return {
        "context": _build_context(eng, as_of, month),
        "total": len(filtered),
        "rows": filtered[:limit],
    }


def _valid_override_events(eng: Engine) -> set[str]:
    valid_pos = set(eng.po["po_id"].astype(str))
    valid_recs = set(eng.rc["receipt_id"].astype(str))
    rec_sum = eng.rc.groupby("po_line_id")["qty"].sum()
    rec_cnt = eng.rc.groupby("po_line_id")["qty"].size()
    got_cnt = eng.pol["po_line_id"].map(rec_cnt).fillna(0)
    got_qty = eng.pol["po_line_id"].map(rec_sum).fillna(0)
    part_lines = eng.pol[(got_cnt > 0) & (got_qty < eng.pol["qty"])]["po_line_id"].astype(str)
    valid_bals = {f"{lid}#bal" for lid in part_lines}
    return valid_pos | valid_recs | valid_bals


@app.get("/api/whatif-options")
def get_whatif_options(
    as_of: str = Query(default="2026-12-15"),
    month: str = Query(default="2026-12"),
):
    as_of = _validate_date_str(as_of, "as_of")
    month = _validate_month(month)
    eng, _, _ = _score_or_400(as_of, month)
    chase_gain_map = {r["event"]: r["value_gain"] for r in _get_chase_rows(as_of, month)}
    prod_names = _product_names()
    vendor_names = dict(zip(_DATA["vendors"]["vendor_id"], _DATA["vendors"]["name"], strict=True))

    rec_sum = eng.rc.groupby("po_line_id")["qty"].sum()
    rec_cnt = eng.rc.groupby("po_line_id")["qty"].size()

    options: list[dict] = []

    # 1. Receipts currently in QC
    for r in eng.rc[eng.rc["checked_at"].isna()].itertuples():
        ev = str(r.receipt_id)
        vid = str(r.vendor_id)
        rm = str(r.rm_code)
        options.append(
            {
                "id": ev,
                "kind": "qc",
                "po_approved": None,
                "po_id": str(r.po_id),
                "so_id": str(r.so_id),
                "vendor_id": vid,
                "vendor_name": str(vendor_names.get(vid, vid)),
                "parts": [{"code": rm, "name": str(prod_names.get(rm, rm))}],
                "value_gain": float(chase_gain_map.get(ev, 0.0)),
            }
        )

    # 2. Partially received PO line balances + open POs
    po_open_parts: dict[str, list[str]] = defaultdict(list)
    po_meta_rows: dict[str, object] = {}
    for r in eng.pol.itertuples():
        cnt = int(rec_cnt.get(r.po_line_id, 0))
        got = int(rec_sum.get(r.po_line_id, 0))
        if got >= int(r.qty):
            continue
        rm = str(r.rm_code)
        vid = str(r.vendor_id)
        if cnt > 0:
            ev = f"{r.po_line_id}#bal"
            options.append(
                {
                    "id": ev,
                    "kind": "balance",
                    "po_approved": bool(r.approved),
                    "po_id": str(r.po_id),
                    "so_id": str(r.so_id),
                    "vendor_id": vid,
                    "vendor_name": str(vendor_names.get(vid, vid)),
                    "parts": [{"code": rm, "name": str(prod_names.get(rm, rm))}],
                    "value_gain": float(chase_gain_map.get(ev, 0.0)),
                }
            )
        else:
            pid = str(r.po_id)
            if rm not in po_open_parts[pid]:
                po_open_parts[pid].append(rm)
            po_meta_rows.setdefault(pid, r)

    for pid, r in po_meta_rows.items():
        vid = str(r.vendor_id)
        parts_list = [
            {"code": c, "name": str(prod_names.get(c, c))} for c in sorted(po_open_parts[pid])
        ]
        options.append(
            {
                "id": pid,
                "kind": "po",
                "po_approved": bool(r.approved),
                "po_id": pid,
                "so_id": str(r.so_id),
                "vendor_id": vid,
                "vendor_name": str(vendor_names.get(vid, vid)),
                "parts": parts_list,
                "value_gain": float(chase_gain_map.get(pid, 0.0)),
            }
        )

    options.sort(key=lambda x: (-x["value_gain"], x["id"]))
    return {"context": _build_context(eng, as_of, month), "supplies": options}


@app.post("/api/whatif")
def post_whatif(req: WhatIfRequest):
    as_of = _validate_date_str(req.as_of, "as_of")
    month = _validate_month(req.month)
    base_eng, base_df, _ = _score_or_400(as_of, month)

    allowed = _valid_override_events(base_eng)
    clean_overrides: dict[str, str] = {}
    for ev, dt_str in req.overrides.items():
        if ev not in allowed:
            raise HTTPException(
                status_code=400,
                detail=f"Event '{ev}' is not an existing PO, receipt, or open balance as of {as_of}",
            )
        clean_overrides[ev] = _validate_date_str(dt_str, f"override[{ev}]")

    ov_key = frozenset(sorted(clean_overrides.items()))
    _, after_df, _ = _score_or_400(as_of, month, frozenset(), ov_key)

    b_m = rollup(base_df, "month").iloc[0]
    a_m = rollup(after_df, "month").iloc[0]

    before_summary = {
        "readiness": float(b_m["readiness"]),
        "expected_value": float(b_m["expected_value"]),
    }
    after_summary = {
        "readiness": float(a_m["readiness"]),
        "expected_value": float(a_m["expected_value"]),
    }
    value_delta = float(a_m["expected_value"] - b_m["expected_value"])

    merged = base_df[
        ["plan_line_id", "build_date", "so_id", "fg_code", "planned_qty", "price", "expected_qty"]
    ].merge(
        after_df[["plan_line_id", "expected_qty"]].rename(columns={"expected_qty": "after_qty"}),
        on="plan_line_id",
    )
    merged["before_val"] = merged["expected_qty"] * merged["price"]
    merged["after_val"] = merged["after_qty"] * merged["price"]
    merged["val_delta"] = merged["after_val"] - merged["before_val"]
    merged["abs_delta"] = merged["val_delta"].abs()

    prod_names = _product_names()
    cust_names = _customer_names()
    so_table = _DATA["sales_orders"].set_index("so_id")
    changed = merged[merged["abs_delta"] > 1e-6].sort_values("abs_delta", ascending=False).head(20)
    changed_out = []
    for r in changed.itertuples():
        so_s = str(r.so_id)
        fg_s = str(r.fg_code)
        cid = str(so_table.loc[so_s, "customer_id"]) if so_s in so_table.index else ""
        changed_out.append(
            {
                "plan_line_id": str(r.plan_line_id),
                "build_date": r.build_date.strftime("%Y-%m-%d"),
                "so_id": so_s,
                "customer_name": str(cust_names.get(cid, cid)),
                "fg_code": fg_s,
                "fg_name": str(prod_names.get(fg_s, fg_s)),
                "planned_qty": int(r.planned_qty),
                "before": float(r.before_val),
                "after": float(r.after_val),
                "before_qty": float(r.expected_qty),
                "after_qty": float(r.after_qty),
                "value_delta": float(r.val_delta),
            }
        )

    return {
        "context": _build_context(base_eng, as_of, month),
        "overrides": clean_overrides,
        "before": before_summary,
        "after": after_summary,
        "value_delta": value_delta,
        "readiness_delta": float(a_m["readiness"] - b_m["readiness"]),
        "changed_lines": changed_out,
    }


@lru_cache(maxsize=64)
def _get_backtest_payload_cached(
    as_of: str,
    month: str,
    plan_until: str | None,
    horizon_end: str | None,
    late_cover_rate: float | None,
) -> dict:
    params: dict[str, object] = {}
    if plan_until is not None:
        params["plan_until"] = plan_until
    if horizon_end is not None:
        params["horizon_end"] = horizon_end
    if late_cover_rate is not None:
        params["late_cover_rate"] = float(late_cover_rate)

    _check_min_snapshot(as_of)
    eng, _, g, s = backtest(_DATA, as_of, month, params=params or None)

    fit = cached_fit_late_cover(_DATA, as_of)
    context = _build_context(eng, as_of, month)

    edges = [-0.01, 0.2, 0.4, 0.6, 0.8, 0.95, 1.0]
    labels = ["0-20%", "20-40%", "40-60%", "60-80%", "80-95%", "95-100%"]
    display_edges = [(0.0, 0.2), (0.2, 0.4), (0.4, 0.6), (0.6, 0.8), (0.8, 0.95), (0.95, 1.0)]

    g_cal = g.copy()
    g_cal["bucket"] = pd.cut(g_cal["pf"], edges, labels=labels)
    calibration = []
    for lbl, (lo, hi) in zip(labels, display_edges, strict=True):
        sub = g_cal[g_cal["bucket"] == lbl]
        cnt = int(len(sub))
        calibration.append(
            {
                "bucket": lbl,
                "low": lo,
                "high": hi,
                "pairs": cnt,
                "planned": int(sub["planned"].sum()) if cnt else 0,
                "predicted_mean": float(sub["pf"].mean()) if cnt else None,
                "actual_mean": float(sub["af"].mean()) if cnt else None,
            }
        )

    prod_names = _product_names()
    pairs_out = [
        {
            "so_id": str(so_id),
            "fg_code": str(fg_code),
            "fg_name": str(prod_names.get(fg_code, fg_code)),
            "planned": int(row["planned"]),
            "predicted": float(row["expected"]),
            "actual": int(row["actual"]),
            "price": float(row["price"]),
        }
        for (so_id, fg_code), row in g.reset_index().set_index(["so_id", "fg_code"]).iterrows()
    ]

    summary = {k: float(v) for k, v in s.items() if not np.isnan(v)}

    return {
        "context": context,
        "summary": summary,
        "late_cover_rate": float(eng.p["late_cover_rate"]),
        "fitted_on": list(fit["fitted_on"]),
        "calibration": calibration,
        "pairs": pairs_out,
    }


def _get_backtest_payload(
    as_of: str,
    month: str,
    plan_until: str | None,
    horizon_end: str | None,
    late_cover_rate: float | None,
) -> dict:
    with _BACKTEST_LOCK:
        return copy.deepcopy(
            _get_backtest_payload_cached(as_of, month, plan_until, horizon_end, late_cover_rate)
        )


@app.get("/api/backtest")
def get_backtest(
    as_of: str = Query(default="2026-11-01"),
    month: str = Query(default="2026-11"),
    plan_until: str | None = Query(default=None),
    horizon_end: str | None = Query(default=None),
    late_cover_rate: float | None = Query(default=None),
):
    as_of = _validate_date_str(as_of, "as_of")
    month = _validate_month(month)

    clean_plan_until = _validate_date_str(plan_until, "plan_until") if plan_until is not None else None
    clean_horizon_end = _validate_date_str(horizon_end, "horizon_end") if horizon_end is not None else None
    clean_lcr: float | None = None
    if late_cover_rate is not None:
        if late_cover_rate < 0.0 or late_cover_rate > 1.0:
            raise HTTPException(status_code=400, detail="late_cover_rate must be between 0 and 1")
        clean_lcr = float(late_cover_rate)

    try:
        return _get_backtest_payload(
            as_of,
            month,
            clean_plan_until,
            clean_horizon_end,
            clean_lcr,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@lru_cache(maxsize=2)
def _get_backtest_cutoffs_cached() -> list[dict]:
    specs: list[tuple[str, str, str, dict[str, object] | None, bool]] = [
        ("2026-11-01", "2026-11", "1-30 Nov", None, False),
        ("2026-11-08", "2026-11", "1-30 Nov", None, False),
        ("2026-11-15", "2026-11", "1-30 Nov", None, False),
        ("2026-11-22", "2026-11", "1-30 Nov", None, False),
        ("2026-12-01", "2026-12", "1-14 Dec", {"horizon_end": "2026-12-14", "plan_until": "2026-12-14"}, False),
        ("2026-12-08", "2026-12", "1-14 Dec", {"horizon_end": "2026-12-14", "plan_until": "2026-12-14"}, False),
        ("2026-12-08", "2026-12", "8-14 Dec only", {"horizon_end": "2026-12-14", "plan_until": "2026-12-14"}, True),
    ]

    dec_from = pd.Timestamp("2026-12-08")
    rows: list[dict] = []
    for as_of, month, window, params, filter_dec8 in specs:
        src = _DATA
        if filter_dec8:
            src = dict(_DATA)
            pp = _DATA["production_plan"]
            src["production_plan"] = pp[
                (pp["build_date"].dt.to_period("M").astype(str) != "2026-12")
                | (pp["build_date"] >= dec_from)
            ].copy()
            act = _DATA["production_actuals"]
            src["production_actuals"] = act[
                (act["build_date"].dt.to_period("M").astype(str) != "2026-12")
                | (act["build_date"] >= dec_from)
            ].copy()

        _, _, g, s = backtest(src, as_of, month, params=params)
        pred_c = float(s["pred_qty"]) * 100.0
        built_c = float(s["act_qty"]) * 100.0
        pred_v = float(s["pred_val"]) * 100.0
        built_v = float(s["act_val"]) * 100.0
        avg_miss = float(s["mae_pair"]) * 100.0
        rows.append(
            {
                "cutoff": as_of,
                "window": window,
                "pred_count_pct": pred_c,
                "built_count_pct": built_c,
                "pred_value_pct": pred_v,
                "built_value_pct": built_v,
                "avg_miss_pts": avg_miss,
                "pairs": len(g),
                "gap_pts": pred_c - built_c,
            }
        )
    return rows


def _get_backtest_cutoffs() -> list[dict]:
    with _CUTOFFS_LOCK:
        return _get_backtest_cutoffs_cached()


@app.get("/api/backtest/cutoffs")
def get_backtest_cutoffs():
    return {"rows": _get_backtest_cutoffs()}


@app.get("/api/data-issues")
def get_data_issues(
    as_of: str = Query(default="2026-12-15"),
    month: str = Query(default="2026-12"),
):
    as_of = _validate_date_str(as_of, "as_of")
    month = _validate_month(month)
    eng, _, _ = _score_or_400(as_of, month)
    return {
        "context": _build_context(eng, as_of, month),
        "issues": _get_data_issues(as_of),
    }


@app.get("/api/inbox")
def get_inbox(
    as_of: str = Query(default="2026-12-15"),
    month: str = Query(default="2026-12"),
):
    as_of = _validate_date_str(as_of, "as_of")
    month = _validate_month(month)
    eng, _, _ = _score_or_400(as_of, month)
    payload = _get_inbox(as_of)
    return {
        "context": _build_context(eng, as_of, month),
        **payload,
    }
