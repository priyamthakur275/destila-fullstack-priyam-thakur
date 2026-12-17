from __future__ import annotations

from collections import defaultdict
import math
from typing import TYPE_CHECKING

import pandas as pd

from app.engine.chase import chase_list

if TYPE_CHECKING:
    from app.engine.score import Engine


def day_flag_label(
    planned_qty: float,
    built_qty: float,
    expected_qty_day: float,
    build_date: pd.Timestamp | str | None = None,
    as_of: pd.Timestamp | str | None = None,
) -> str:
    todo = planned_qty - built_qty
    if todo <= 0:
        return "Built"
    if build_date is not None and as_of is not None and pd.Timestamp(build_date) < pd.Timestamp(as_of):
        return "Behind plan"
    p_day = (expected_qty_day - built_qty) / todo
    if p_day >= 0.8:
        return "On track"
    if p_day >= 0.4:
        return "At risk"
    return "Unlikely on the day"


def compute_day_flags(
    df_month: pd.DataFrame,
    df_day: pd.DataFrame,
    as_of: pd.Timestamp | str | None = None,
) -> dict[str, str]:
    day_exp = dict(zip(df_day["plan_line_id"], df_day["expected_qty"], strict=True))
    flags: dict[str, str] = {}
    for r in df_month.itertuples():
        exp_d = float(day_exp.get(r.plan_line_id, r.expected_qty))
        flags[r.plan_line_id] = day_flag_label(
            float(r.planned_qty),
            float(r.built_qty),
            exp_d,
            build_date=r.build_date,
            as_of=as_of,
        )
    return flags


def _whole_pcs(val: float) -> int:
    return int(math.ceil(val - 1e-6)) if val > 0 else 0


def _status_rank(status: str) -> int:
    if status.startswith("No PO"):
        return 0
    if status == "Waiting on supply":
        return 1
    if status == "On the way":
        return 2
    if status == "In stores":
        return 3
    if status == "Common stock":
        return 4
    return 5


def product_parts(engine: Engine, df: pd.DataFrame, so_id: str, fg_code: str) -> list[dict[str, object]]:
    sub = df[(df["so_id"] == so_id) & (df["fg_code"] == fg_code)]
    prod_names = dict(zip(engine.d["products"]["product_code"], engine.d["products"]["name"], strict=True))

    todo_lines = [r for r in sub.itertuples() if (r.planned_qty - r.built_qty) > 0 and r.parts]
    if not todo_lines:
        bom_fg = engine.d["bom"][engine.d["bom"]["fg_code"] == fg_code]
        pending_bom = (bom_fg["bom_status"] == "pending").any()
        rem_todo = float((sub["planned_qty"] - sub["built_qty"]).clip(lower=0).sum())
        fallback_rows = []
        for b in bom_fg.itertuples():
            rm = b.rm_code
            q = int(b.qty_per_fg) if float(b.qty_per_fg).is_integer() else float(b.qty_per_fg)
            is_pooled = rm in engine.pooled
            need_total = float(rem_todo * q)
            if is_pooled:
                free_start = float(engine.stock.get((rm, "FREE"), 0))
            else:
                free_start = float(max(0.0, engine.stock.get((rm, so_id), 0)))
            shortfall = max(0.0, need_total - free_start) if not is_pooled else 0.0
            if is_pooled:
                status = "Common stock"
            elif pending_bom and rem_todo > 0:
                status = "Waiting on supply" if free_start < need_total - 1e-9 else "In stores"
            elif free_start >= need_total - 1e-9:
                status = "In stores"
            else:
                status = f"No PO for {_whole_pcs(shortfall)} pcs"
            fallback_rows.append(
                {
                    "rm_code": rm,
                    "rm_name": str(prod_names.get(rm, rm)),
                    "qty_per_fg": q,
                    "pooled": bool(is_pooled),
                    "need_total": need_total,
                    "free_at_start": free_start,
                    "shortfall_units": _whole_pcs(shortfall),
                    "shortfall_exact": float(shortfall),
                    "status": status,
                    "lots": [],
                }
            )
        fallback_rows.sort(key=lambda x: (_status_rank(x["status"]), x["rm_code"]))
        return fallback_rows

    first_parts = {p["rm_code"]: p for p in todo_lines[0].parts}
    rm_order = [p["rm_code"] for p in todo_lines[0].parts]
    need_totals = defaultdict(float)
    lots_by_rm: dict[str, dict[str, dict]] = {rm: {} for rm in rm_order}

    for r in todo_lines:
        for p in r.parts:
            rm = p["rm_code"]
            need_totals[rm] += float(p["need"])
            for lot in p["lots"]:
                ev = lot["event"]
                if ev not in lots_by_rm[rm]:
                    lots_by_rm[rm][ev] = dict(lot)
                else:
                    existing = lots_by_rm[rm][ev]
                    if lot["needed"]:
                        existing["needed"] = True
                        existing["p"] = lot["p"]

    rows = []
    for rm in rm_order:
        fp = first_parts[rm]
        is_pooled = bool(fp["pooled"])
        need_total = float(need_totals[rm])
        free_at_start = float(max(0.0, fp["free_before"]))
        dedup_lots = list(lots_by_rm[rm].values())
        sum_lots = sum(float(lot["qty_effective"]) for lot in dedup_lots)
        shortfall = 0.0 if is_pooled else float(max(0.0, need_total - free_at_start - sum_lots))
        if shortfall < 1e-9:
            shortfall = 0.0

        needed_lots = [lot for lot in dedup_lots if lot["needed"]]
        if is_pooled:
            status = "Common stock"
        elif free_at_start >= need_total - 1e-9:
            status = "In stores"
        elif shortfall > 0:
            status = f"No PO for {_whole_pcs(shortfall)} pcs"
        elif all((lot["p"] is not None and lot["p"] >= 0.9) for lot in needed_lots):
            status = "On the way"
        else:
            status = "Waiting on supply"

        rows.append(
            {
                "rm_code": rm,
                "rm_name": str(prod_names.get(rm, rm)),
                "qty_per_fg": fp["qty_per_fg"],
                "pooled": is_pooled,
                "need_total": need_total,
                "free_at_start": free_at_start,
                "shortfall_units": _whole_pcs(shortfall),
                "shortfall_exact": shortfall,
                "status": status,
                "lots": dedup_lots,
            }
        )

    rows.sort(key=lambda x: (_status_rank(x["status"]), x["rm_code"]))
    return rows


def _person_by_id(people_df: pd.DataFrame, person_id: str | None) -> dict | None:
    if not person_id or pd.isna(person_id):
        return None
    sub = people_df[people_df["person_id"] == str(person_id)]
    if sub.empty:
        return None
    r = sub.iloc[0]
    return {"person_id": str(r["person_id"]), "name": str(r["name"]), "role": str(r["role"])}


def _person_by_role(people_df: pd.DataFrame, role: str) -> dict:
    sub = people_df[people_df["role"] == role]
    if sub.empty:
        return {"person_id": "", "name": role, "role": role}
    r = sub.iloc[0]
    return {"person_id": str(r["person_id"]), "name": str(r["name"]), "role": str(r["role"])}


def _is_po_approved(engine, po_id: str | None) -> bool:
    if not po_id or pd.isna(po_id):
        return False
    sub = engine.po[engine.po["po_id"] == str(po_id)]
    if sub.empty:
        return False
    return bool(sub.iloc[0]["approved"])


def owner_for(engine: Engine, meta: dict[str, object]) -> dict[str, str]:
    people_df = engine.d["people"]
    kind = meta["kind"]

    if kind == "po":
        if _is_po_approved(engine, meta.get("po_id")):
            p = _person_by_id(people_df, meta.get("buyer_id"))
            return p if p is not None else _person_by_role(people_df, "Purchase head")
        return _person_by_role(people_df, "Purchase head")

    if kind == "balance":
        p = _person_by_id(people_df, meta.get("buyer_id"))
        return p if p is not None else _person_by_role(people_df, "Purchase head")

    if kind == "qc":
        return _person_by_role(people_df, "IQC inspector")

    if kind == "bom_pending":
        return _person_by_role(people_df, "NPD head")

    if kind == "no_po":
        parts = list(meta.get("parts") or [])
        if len(parts) >= 8:
            return _person_by_role(people_df, "Planning head")
        if parts and len(engine.pol):
            sub = engine.pol[engine.pol["rm_code"].isin(parts)]
            if not sub.empty:
                last_row = sub.sort_values(["created_at", "po_id"]).iloc[-1]
                p = _person_by_id(people_df, last_row["buyer_id"])
                if p is not None:
                    return p
        return _person_by_role(people_df, "Purchase head")

    return _person_by_role(people_df, "Purchase head")


def _lane_median_leads(engine) -> dict[str, int]:
    pol = engine.pol[engine.pol["approved"]].copy()
    if pol.empty or engine.rc.empty:
        return {"Domestic": 14, "Import": 21}
    pol["first_grn"] = pol["po_line_id"].map(engine.rc.groupby("po_line_id")["grn_date"].min())
    rec = pol[pol["first_grn"].notna()].copy()
    if rec.empty:
        return {"Domestic": 14, "Import": 21}
    rec["lead"] = (rec["first_grn"] - rec["approved_at"].dt.normalize()).dt.days
    meds = rec.groupby("lane")["lead"].median().to_dict()
    return {
        "Domestic": int(round(float(meds.get("Domestic", 14.0)))),
        "Import": int(round(float(meds.get("Import", meds.get("Domestic", 21.0))))),
    }


def _last_part_lane(engine, rm_code: str) -> str:
    if len(engine.pol):
        sub = engine.pol[engine.pol["rm_code"] == rm_code]
        if not sub.empty:
            return str(sub.sort_values(["created_at", "po_id"]).iloc[-1]["lane"])
    return "Domestic"


def compute_latest_raise(engine: Engine, month: str, parts: list[str]) -> str:
    month_end = (
        pd.Timestamp(engine.p["horizon_end"])
        if engine.p["horizon_end"]
        else pd.Period(month).end_time.normalize()
    )
    needed_month_end = max(
        month_end - pd.Timedelta(days=engine.p["ready_buffer_days"]),
        engine.t,
    )
    lane_meds = _lane_median_leads(engine)
    leads = [lane_meds.get(_last_part_lane(engine, rm), lane_meds["Domestic"]) for rm in parts] or [
        lane_meds["Domestic"]
    ]
    lead_days = max(leads)
    dt = needed_month_end - pd.Timedelta(days=int(engine.p["qc_lag_days"]) + lead_days)
    if dt < engine.t:
        return "LATE"
    return dt.strftime("%Y-%m-%d")


def _fmt_short_date(dt_str: str | None) -> str:
    if not dt_str:
        return ""
    ts = pd.Timestamp(dt_str)
    return f"{ts.strftime('%a')} {ts.day} {ts.strftime('%b')}"


def action_text(
    meta: dict[str, object],
    needed_by: str | None,
    latest_raise: str | None,
    *,
    engine: Engine | None = None,
) -> str:
    kind = meta["kind"]
    ev = str(meta["event"])

    prod_names: dict[str, str] = {}
    vendor_names: dict[str, str] = {}
    po_approved = True
    if engine is not None:
        prod_names = dict(zip(engine.d["products"]["product_code"], engine.d["products"]["name"], strict=True))
        vendor_names = dict(zip(engine.d["vendors"]["vendor_id"], engine.d["vendors"]["name"], strict=True))
        if kind == "po":
            po_approved = _is_po_approved(engine, meta.get("po_id"))
    else:
        po_approved = bool(meta.get("po_approved", True))

    parts_codes = sorted(list(meta.get("parts") or []))
    parts_str = ", ".join(str(prod_names.get(c, c)) for c in parts_codes)
    vid = meta.get("vendor_id")
    vendor_str = str(vendor_names.get(str(vid), str(vid))) if vid and not pd.isna(vid) else "supplier"
    needed_str = _fmt_short_date(needed_by)
    needed_now = bool(
        engine is not None and needed_by and pd.Timestamp(needed_by) <= engine.t
    )
    needed_tail = "needed now" if needed_now else f"needed by {needed_str}"

    if kind == "po":
        po_id = str(meta.get("po_id") or ev)
        if po_approved:
            return f"Chase {vendor_str} for {po_id} ({parts_str}) \u2014 {needed_tail}"
        return f"Approve {po_id} ({parts_str}) \u2014 {needed_tail}"

    if kind == "balance":
        po_line = ev.split("#", 1)[0]
        return f"Chase balance on {po_line} from {vendor_str} \u2014 {needed_tail}"

    if kind == "qc":
        return f"Clear quality check on {ev}"

    if kind == "bom_pending":
        fg_code = ev.split(":", 1)[1] if ":" in ev else ev
        fg_name = str(prod_names.get(fg_code, fg_code))
        return f"Approve the BOM for {fg_name}"

    if kind == "no_po":
        so_id = str(meta.get("so_id") or "")
        if len(parts_codes) >= 8:
            return f"Check order {so_id}: {len(parts_codes)} parts have no PO at all"
        if not latest_raise or latest_raise == "LATE" or (
            engine is not None and pd.Timestamp(latest_raise) < engine.t
        ):
            return f"Raise PO for {parts_str} on {so_id} \u2014 already late, raise today"
        return f"Raise PO for {parts_str} on {so_id} by {_fmt_short_date(latest_raise)}"

    return ev


def enriched_chase_rows(engine: Engine, df: pd.DataFrame, month: str) -> list[dict[str, object]]:
    base_ch = chase_list(engine, df)
    if base_ch.empty:
        return []

    prod_names = dict(zip(engine.d["products"]["product_code"], engine.d["products"]["name"], strict=True))
    vendor_names = dict(zip(engine.d["vendors"]["vendor_id"], engine.d["vendors"]["name"], strict=True))

    event_earliest_build: dict[str, pd.Timestamp] = {}
    event_orders: dict[str, list[tuple[str, str]]] = defaultdict(list)
    event_orders_seen: dict[str, set[tuple[str, str]]] = defaultdict(set)

    buf = pd.Timedelta(days=int(engine.p["ready_buffer_days"]))
    for r in df.itertuples():
        todo = r.planned_qty - r.built_qty
        pair = (str(r.so_id), str(r.fg_code))
        line_needed = max(r.build_date - buf, engine.t)
        for _, evs, _, _ in r.segments:
            for ev in evs:
                if pair not in event_orders_seen[ev]:
                    event_orders_seen[ev].add(pair)
                    event_orders[ev].append(pair)
                if todo > 0:
                    prev = event_earliest_build.get(ev)
                    if prev is None or line_needed < prev:
                        event_earliest_build[ev] = line_needed

    rows: list[dict] = []
    for idx, r in enumerate(base_ch.itertuples(), start=1):
        ev = str(r.event)
        meta = dict(engine.event_meta[ev])
        parts_codes = sorted(list(r.parts))
        meta["parts"] = parts_codes

        needed_dt = event_earliest_build.get(ev)
        needed_by = needed_dt.strftime("%Y-%m-%d") if needed_dt is not None else engine.t.strftime("%Y-%m-%d")

        latest_raise = None
        if r.kind == "no_po" and len(parts_codes) < 8:
            latest_raise = compute_latest_raise(engine, month, parts_codes)

        owner = owner_for(engine, meta)
        act = action_text(meta, needed_by, latest_raise, engine=engine)

        po_id = None if (r.po_id is None or pd.isna(r.po_id)) else str(r.po_id)
        po_approved = _is_po_approved(engine, po_id) if str(r.kind) == "po" else None
        vid = None if (r.vendor_id is None or pd.isna(r.vendor_id)) else str(r.vendor_id)
        vendor_obj = {"id": vid, "name": str(vendor_names.get(vid, vid))} if vid else None

        rows.append(
            {
                "rank": idx,
                "event": ev,
                "kind": str(r.kind),
                "po_approved": po_approved,
                "action": act,
                "owner": owner,
                "value_gain": float(r.value_gain),
                "needed_by": needed_by,
                "orders_affected": [{"so_id": s, "fg_code": f} for s, f in event_orders[ev]],
                "po_id": po_id,
                "vendor": vendor_obj,
                "parts": [{"code": c, "name": str(prod_names.get(c, c))} for c in parts_codes],
            }
        )

    return rows
