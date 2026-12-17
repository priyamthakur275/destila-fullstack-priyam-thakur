from collections import defaultdict

import numpy as np
import pandas as pd

from app.engine.ledger import compute_stock
from app.engine.params import PARAMS
from app.engine.rates import fit_models


def select_plan(pp: pd.DataFrame, month: str) -> tuple[pd.DataFrame, str, str]:
    """Plan for a month: its final version if one exists, else its latest draft version."""
    m = pp[pp.build_date.dt.to_period("M").astype(str) == month]
    if m.empty:
        raise ValueError(f"no plan lines for {month}")
    fin = m[m.plan_status == "final"]
    pick = fin if len(fin) else m
    version = sorted(pick.plan_version.unique())[-1]
    out = pick[pick.plan_version == version].copy()
    return out, version, out.plan_status.iloc[0]


class Engine:
    def __init__(
        self,
        d: dict[str, pd.DataFrame],
        as_of: str | pd.Timestamp,
        params: dict[str, object] | None = None,
        overrides: dict[str, str] | None = None,
    ) -> None:
        self.d, self.t = d, pd.Timestamp(as_of)
        self.overrides = dict(overrides or {})
        self.event_meta = {}
        user_params = dict(params or {})
        if "late_cover_rate" in user_params and user_params["late_cover_rate"] is not None:
            self.fitted_on = []
        else:
            from app.engine.backtest import cached_fit_late_cover

            fit = cached_fit_late_cover(d, self.t)
            user_params["late_cover_rate"] = fit["late_cover_rate"]
            self.fitted_on = list(fit["fitted_on"])
        self.p = dict(PARAMS, **user_params)
        self._known()
        self._stock()
        self._models()

    def _known(self):
        d, t = self.d, self.t
        po = d["purchase_orders"]
        self.po = po[po.created_at < t].copy()
        self.po["approved"] = self.po.approved_at.notna() & (self.po.approved_at < t)
        self.pol = d["purchase_order_lines"].merge(self.po, on="po_id").merge(
            d["vendors"][["vendor_id", "lane"]], on="vendor_id"
        )
        self._qc = d["quality_checks"][d["quality_checks"].checked_at < t]
        self.rc = (
            d["receipts"][d["receipts"].grn_date < t]
            .merge(
                self.pol[["po_line_id", "po_id", "rm_code", "so_id", "vendor_id", "buyer_id"]],
                on="po_line_id",
            )
            .merge(self._qc, on="receipt_id", how="left")
        )
        self.act = d["production_actuals"][d["production_actuals"].build_date < t]

    def _stock(self):
        self.stock, self.untracked, self.pooled, self.snapshot_used = compute_stock(
            self.d, self.t, self.rc, self.act
        )

    def _models(self):
        (
            self.lane_h,
            self.vendor_factor,
            self.balance_h,
            self.approval_h,
            self.yield_,
        ) = fit_models(self.po, self.pol, self.rc, self.t, self.p)

    def audit(self) -> dict[str, pd.Timestamp]:
        return dict(
            po_created_at=self.po["created_at"].max(),
            po_approved_at=self.po.loc[self.po["approved"], "approved_at"].max(),
            receipt_grn_date=self.rc["grn_date"].max(),
            qc_checked_at=self._qc["checked_at"].max(),
            build_date=self.act["build_date"].max(),
            snapshot_date=self.snapshot_used,
        )

    @staticmethod
    def _p_within(h: np.ndarray, age: int, days: int) -> float:
        if days <= 0:
            return 0.0
        return float(1 - np.exp(-h[age : age + days].sum()))

    def p_event(self, lot: dict[str, object], deadline: pd.Timestamp) -> float:
        ov = self.overrides.get(lot["event"])
        if ov is not None:
            return 1.0 if pd.Timestamp(ov) + pd.Timedelta(days=self.p["qc_lag_days"]) <= deadline else 0.0
        days = (deadline - pd.Timedelta(days=self.p["qc_lag_days"]) - self.t).days + 1
        kind, r = lot["kind"], lot["row"]
        if kind == "qc":
            return 1.0 if (deadline - self.t).days >= 0 else 0.0
        if days <= 0:
            return 0.0
        H = self.p["horizon_days"]
        if kind == "balance":
            return self._p_within(self.balance_h, min((self.t - r["first_grn"]).days, H - 1), days)
        h = self.lane_h[r["lane"]] * self.vendor_factor.get(r["vendor_id"], 1.0)
        if r["approved"]:
            return self._p_within(h, min((self.t - r["approved_at"].normalize()).days, H - 1), days)
        wage = min((self.t - r["created_at"].normalize()).days, H - 1)
        ha = self.approval_h[wage : wage + days]
        surv = np.exp(-np.concatenate([[0], np.cumsum(ha)]))
        p_appr_day = surv[:-1] * (1 - np.exp(-ha))
        return float(sum(p_appr_day[w] * self._p_within(h, 0, days - w - 1) for w in range(len(ha))))

    def supply_lots(self, rm: str, so: str) -> list[dict[str, object]]:
        lots = []
        rc = self.rc[(self.rc.rm_code == rm) & (self.rc.so_id == so)]

        def y(v: str) -> float:
            return float(self.yield_.get(v, 1.0))
        for r in rc[rc.checked_at.isna()].itertuples():
            lots.append(
                dict(
                    key=r.receipt_id,
                    event=r.receipt_id,
                    kind="qc",
                    qty=r.qty * y(r.vendor_id),
                    row=r._asdict(),
                    po_id=r.po_id,
                    order=0,
                    rm=rm,
                )
            )
        for r in self.pol[(self.pol.rm_code == rm) & (self.pol.so_id == so)].itertuples():
            got = rc[rc.po_line_id == r.po_line_id]
            bal = r.qty - got.qty.sum()
            if bal <= 0:
                continue
            row = r._asdict()
            if len(got):
                row["first_grn"] = got.grn_date.min()
                lots.append(
                    dict(
                        key=r.po_line_id + "#bal",
                        event=r.po_line_id + "#bal",
                        kind="balance",
                        qty=bal * y(r.vendor_id),
                        row=row,
                        po_id=r.po_id,
                        order=1,
                        rm=rm,
                    )
                )
            else:
                lots.append(
                    dict(
                        key=r.po_line_id,
                        event=r.po_id,
                        kind="po",
                        qty=bal * y(r.vendor_id),
                        row=row,
                        po_id=r.po_id,
                        order=2 if r.approved else 3,
                        rm=rm,
                    )
                )
        lots.sort(key=lambda L: (L["order"], L["row"].get("created_at", self.t)))
        return lots

    def score_month(self, month: str) -> tuple[pd.DataFrame, pd.DataFrame]:
        d, t = self.d, self.t
        plan, self.plan_version, self.plan_status = select_plan(d["production_plan"], month)
        cancelled = set(d["sales_orders"][d["sales_orders"].status == "cancelled"].so_id)
        excluded = plan[plan.so_id.isin(cancelled)]
        plan = plan[~plan.so_id.isin(cancelled)].sort_values(["build_date", "plan_line_id"])
        if self.p["plan_until"]:
            plan = plan[plan.build_date <= pd.Timestamp(self.p["plan_until"])]
            if plan.empty:
                raise ValueError(f"no plan lines for {month} up to {self.p['plan_until']}")
        price = d["sales_order_lines"].groupby(["so_id", "fg_code"]).unit_price.mean()
        fg_med = d["sales_order_lines"].groupby("fg_code").unit_price.median()
        plan["price_missing"] = [(s, f) not in price.index for s, f in zip(plan.so_id, plan.fg_code, strict=True)]
        plan["price"] = [price.get((s, f), fg_med.get(f)) for s, f in zip(plan.so_id, plan.fg_code, strict=True)]
        m0 = pd.Period(month).start_time
        built = self.act[self.act.build_date >= m0].groupby(["so_id", "fg_code"]).built_qty.sum().to_dict()
        bom = d["bom"]
        pending_fg = set(bom[bom.bom_status == "pending"].fg_code)
        bom_by_fg = {f: g for f, g in bom.groupby("fg_code")}
        used = defaultdict(float)
        if self.p["backlog_first"]:
            fp = d["production_plan"][d["production_plan"].plan_status == "final"]
            prev = fp[(fp.build_date < m0) & fp.so_id.isin(plan.so_id)].groupby(["so_id", "fg_code"]).planned_qty.sum()
            done = self.act.groupby(["so_id", "fg_code"]).built_qty.sum()
            for (s, f), q in prev.items():
                owed = max(q - done.get((s, f), 0), 0)
                for r in bom_by_fg[f].itertuples():
                    used[(r.rm_code, s)] += owed * r.qty_per_fg
        lots_cache, out = {}, []
        left_built = dict(built)
        for L in plan.itertuples():
            k = (L.so_id, L.fg_code)
            take = min(left_built.get(k, 0), L.planned_qty)
            left_built[k] = left_built.get(k, 0) - take
            todo = L.planned_qty - take
            rec = dict(
                plan_line_id=L.plan_line_id,
                build_date=L.build_date,
                so_id=L.so_id,
                fg_code=L.fg_code,
                planned_qty=L.planned_qty,
                built_qty=take,
                price=L.price,
                price_missing=L.price_missing,
                segments=[],
                parts=[],
                expected_qty=float(take),
            )
            if todo > 0:
                if L.fg_code in pending_fg:
                    bk = "bom:" + L.fg_code
                    self.event_meta.setdefault(
                        bk,
                        dict(
                            event=bk,
                            kind="bom_pending",
                            po_id=None,
                            vendor_id=None,
                            buyer_id=None,
                            so_id=L.so_id,
                            parts=set(),
                        ),
                    )
                    rec["segments"] = [(todo, {bk: 0.0}, 0.0, "BOM not approved")]
                else:
                    month_end = (
                        pd.Timestamp(self.p["horizon_end"])
                        if self.p["horizon_end"]
                        else pd.Period(month).end_time.normalize()
                    )
                    target = month_end if self.p["horizon"] == "month_end" else L.build_date
                    deadline = max(target - pd.Timedelta(days=self.p["ready_buffer_days"]), t)
                    rec.update(self._line(L, todo, deadline, bom_by_fg[L.fg_code], used, lots_cache))
            out.append(rec)
        return pd.DataFrame(out), excluded

    def _line(self, L, todo, deadline, bomf, used, lots_cache):
        """Split the line's units into segments; each segment needs a prefix of supply lots per part."""
        per_rm = []
        part_records = []
        for b in bomf.itertuples():
            rm, q = b.rm_code, b.qty_per_fg
            need_qty = todo * q
            q_val = int(q) if float(q).is_integer() else float(q)
            if rm in self.pooled:
                part_records.append(
                    dict(
                        rm_code=rm,
                        qty_per_fg=q_val,
                        pooled=True,
                        need=float(need_qty),
                        free_before=float(self.stock.get((rm, "FREE"), 0)),
                        raw_lots=[],
                    )
                )
                continue
            key = (rm, L.so_id)
            free = self.stock.get(key, 0) - used[key]
            if key not in lots_cache:
                lots_cache[key] = self.supply_lots(rm, L.so_id)
            pts, cum, req = [(max(free, 0) / q, [])], free, []
            raw_lots = []
            for lot in lots_cache[key]:
                is_needed = cum < need_qty - 1e-9
                cum += lot["qty"]
                req = req + [lot]
                pts.append((max(cum, 0) / q, list(req)))
                raw_lots.append((lot, is_needed))
            per_rm.append((rm, pts))
            used[key] += todo * q
            part_records.append(
                dict(
                    rm_code=rm,
                    qty_per_fg=q_val,
                    pooled=False,
                    need=float(need_qty),
                    free_before=float(free),
                    raw_lots=raw_lots,
                )
            )
        cuts = sorted({0.0, float(todo)} | {min(max(u, 0), todo) for _, pts in per_rm for u, _ in pts})
        segs, exp, pe_cache = [], 0.0, {}
        for lo, hi in zip(cuts[:-1], cuts[1:], strict=True):
            if hi - lo < 1e-9:
                continue
            mid = (lo + hi) / 2
            events, short = {}, []
            for rm, pts in per_rm:
                need = next((req for u, req in pts if u >= mid - 1e-9), None)
                if need is None:
                    short.append(rm)
                    continue
                for lot in need:
                    events.setdefault(lot["event"], lot)
            if short:
                days_left = max((deadline - self.t).days, 0)
                pc = self.p["late_cover_rate"] * min(1.0, days_left / 30)
                nk = "nopo:" + L.so_id + ":" + "+".join(sorted(short))
                self.event_meta.setdefault(
                    nk,
                    dict(
                        event=nk,
                        kind="no_po",
                        po_id=None,
                        vendor_id=None,
                        buyer_id=None,
                        so_id=L.so_id,
                        parts=set(short),
                    ),
                )
                segs.append((hi - lo, {nk: pc}, pc, "No PO yet for " + ", ".join(short)))
                exp += (hi - lo) * pc
                continue
            p = 1.0
            for ev, lot in events.items():
                if ev not in pe_cache:
                    pe_cache[ev] = self.p_event(lot, deadline)
                p *= pe_cache[ev]
                m = self.event_meta.setdefault(
                    ev,
                    dict(
                        event=ev,
                        kind=lot["kind"],
                        po_id=lot["po_id"],
                        vendor_id=lot["row"].get("vendor_id"),
                        buyer_id=lot["row"].get("buyer_id"),
                        so_id=L.so_id,
                        parts=set(),
                    ),
                )
                m["parts"].add(lot["rm"])
            segs.append(
                (
                    hi - lo,
                    {ev: pe_cache[ev] for ev in sorted(events)},
                    p,
                    "waiting on supply" if events else "covered by stock",
                )
            )
            exp += (hi - lo) * p

        parts_out = []
        for pr in part_records:
            lots_out = []
            for lot, is_needed in pr["raw_lots"]:
                if is_needed:
                    ev = lot["event"]
                    if ev not in pe_cache:
                        pe_cache[ev] = self.p_event(lot, deadline)
                    p_val = float(pe_cache[ev])
                else:
                    p_val = None
                lots_out.append(
                    dict(
                        event=lot["event"],
                        kind=lot["kind"],
                        po_id=lot["po_id"],
                        po_approved=bool(lot["row"].get("approved", False)) if lot["kind"] == "po" else None,
                        ref=lot["key"],
                        qty_effective=float(lot["qty"]),
                        needed=bool(is_needed),
                        p=p_val,
                    )
                )
            parts_out.append(
                dict(
                    rm_code=pr["rm_code"],
                    qty_per_fg=pr["qty_per_fg"],
                    pooled=pr["pooled"],
                    need=pr["need"],
                    free_before=pr["free_before"],
                    lots=lots_out,
                )
            )
        return dict(segments=segs, expected_qty=L.planned_qty - todo + exp, parts=parts_out)
