"""Reference Plan Readiness engine (prototype used to lock the spec).

Usage: python engine_ref.py <data-dir> <as_of YYYY-MM-DD> <plan month YYYY-MM>
"""
import sys
from collections import defaultdict

import numpy as np
import pandas as pd

PARAMS = dict(
    qc_lag_days=2,
    ready_buffer_days=1,
    age_bands=(0, 15, 30, 60),
    vendor_shrink_k=10.0,
    use_vendor_factor=True,
    use_yield=True,
    backlog_first=False,
    horizon='month_end',
    late_cover_rate=0.25,
    horizon_end=None,
    plan_until=None,
    horizon_days=400,
)


def load(root):
    t = root + "/tables/"
    rd = lambda n: pd.read_csv(t + n + ".csv")
    d = {n: rd(n) for n in ["inventory_snapshots", "production_actuals", "production_plan", "bom",
                            "purchase_orders", "receipts", "quality_checks", "sales_orders",
                            "sales_order_lines", "vendors", "people", "products"]}
    d["purchase_order_lines"] = rd("purchase_order_lines").drop_duplicates("po_line_id")
    for n, cols in {"inventory_snapshots": ["snapshot_date"], "production_actuals": ["build_date"],
                    "production_plan": ["build_date"], "receipts": ["gate_date", "grn_date"],
                    "purchase_order_lines": ["promised_date"], "sales_orders": ["due_date", "created_at"],
                    "purchase_orders": ["created_at", "approved_at"], "quality_checks": ["checked_at"]}.items():
        for c in cols:
            d[n][c] = pd.to_datetime(d[n][c])
    d["inventory_snapshots"]["so_id"] = d["inventory_snapshots"].so_id.fillna("FREE")
    return d


def band_hazard(start, end, observed, t, bands):
    """Piecewise-constant daily hazard per age band from (start, end-or-t, observed) intervals."""
    dur = (end.where(observed, t) - start).dt.days.clip(lower=0).to_numpy()
    obs = observed.to_numpy()
    edges = list(bands) + [10 ** 6]
    out = []
    for lo, hi in zip(edges[:-1], edges[1:]):
        expo = np.clip(np.minimum(dur, hi) - lo, 0, None).sum()
        ev = (obs & (dur >= lo) & (dur < hi)).sum()
        out.append(ev / expo if expo > 0 else 0.0)
    return np.array(out)


def daily_hazards(h, bands, horizon):
    idx = np.searchsorted(np.array(bands), np.arange(horizon), side="right") - 1
    return h[idx]


class Engine:
    def __init__(self, d, as_of, params=None, overrides=None):
        self.d, self.t = d, pd.Timestamp(as_of)
        self.overrides = dict(overrides or {})
        self.event_meta = {}
        self.p = dict(PARAMS, **(params or {}))
        self._known()
        self._stock()
        self._models()

    def _known(self):
        d, t = self.d, self.t
        po = d["purchase_orders"]
        self.po = po[po.created_at < t].copy()
        self.po["approved"] = self.po.approved_at.notna() & (self.po.approved_at < t)
        self.pol = d["purchase_order_lines"].merge(self.po, on="po_id").merge(
            d["vendors"][["vendor_id", "lane"]], on="vendor_id")
        qc = d["quality_checks"][d["quality_checks"].checked_at < t]
        self.rc = d["receipts"][d["receipts"].grn_date < t].merge(
            self.pol[["po_line_id", "po_id", "rm_code", "so_id", "vendor_id", "buyer_id"]], on="po_line_id"
        ).merge(qc, on="receipt_id", how="left")
        self.act = d["production_actuals"][d["production_actuals"].build_date < t]

    def _stock(self):
        d, t = self.d, self.t
        inv = d["inventory_snapshots"]
        s0 = inv[inv.snapshot_date <= t].snapshot_date.max()
        base = inv[inv.snapshot_date == s0].groupby(["rm_code", "so_id"]).qty_usable.sum()
        bom = d["bom"][["fg_code", "rm_code", "qty_per_fg"]]
        passed = self.rc[self.rc.checked_at.notna()]
        add = passed[passed.checked_at.dt.normalize() >= s0].groupby(["rm_code", "so_id"]).qty_passed.sum()
        a = self.act[self.act.build_date >= s0].merge(bom, on="fg_code")
        sub = (a.built_qty * a.qty_per_fg).groupby([a.rm_code, a.so_id]).sum()
        idx = base.index.union(add.index).union(sub.index)
        st = base.reindex(idx, fill_value=0) + add.reindex(idx, fill_value=0) - sub.reindex(idx, fill_value=0)
        self.untracked = set(d["bom"].rm_code) - set(inv.rm_code)
        aa = self.act.merge(bom, on="fg_code")
        aa = aa[aa.rm_code.isin(self.untracked)]
        led = passed[passed.rm_code.isin(self.untracked)].groupby(["rm_code", "so_id"]).qty_passed.sum().sub(
            (aa.built_qty * aa.qty_per_fg).groupby([aa.rm_code, aa.so_id]).sum(), fill_value=0)
        st = pd.concat([st[~st.index.get_level_values(0).isin(self.untracked)], led])
        self.stock = st.clip(lower=0).to_dict()
        self.pooled = set(inv[inv.so_id == "FREE"].rm_code)
        self.snapshot_used = s0

    def _models(self):
        t, b, H = self.t, self.p["age_bands"], self.p["horizon_days"]
        pol = self.pol[self.pol.approved].copy()
        pol["first_grn"] = pol.po_line_id.map(self.rc.groupby("po_line_id").grn_date.min())
        pol["a"] = pol.approved_at.dt.normalize()
        obs = pol.first_grn.notna()
        self.lane_h = {ln: daily_hazards(band_hazard(g.a, g.first_grn, obs[g.index], t, b), b, H)
                       for ln, g in pol.groupby("lane")}
        self.vendor_factor = {}
        if self.p["use_vendor_factor"]:
            k = self.p["vendor_shrink_k"]
            for v, g in pol.groupby("vendor_id"):
                h = self.lane_h[g.lane.iloc[0]]
                dur = (g.first_grn.where(obs[g.index], t) - g.a).dt.days.clip(lower=0).to_numpy()
                expected = sum(h[:min(x, H)].sum() for x in dur)
                events = obs[g.index].sum()
                self.vendor_factor[v] = (events + k) / (expected + k)
        gr = self.rc.groupby("po_line_id").agg(n=("grn_date", "size"), g0=("grn_date", "min"),
                                               g1=("grn_date", "max"), q=("qty", "sum"))
        gr = gr.join(self.pol.set_index("po_line_id").qty.rename("ordered"))
        split = gr[(gr.n >= 2) | (gr.q < gr.ordered)]
        self.balance_h = daily_hazards(band_hazard(split.g0, split.g1, split.n >= 2, t, b), b, H)
        po = self.po
        self.approval_h = daily_hazards(band_hazard(po.created_at.dt.normalize(), po.approved_at.dt.normalize(),
                                                    po.approved, t, b), b, H)
        q = self.rc[self.rc.checked_at.notna()].groupby("vendor_id")[["qty_passed", "qty_rejected"]].sum()
        self.yield_ = (q.qty_passed / (q.qty_passed + q.qty_rejected)).to_dict() if self.p["use_yield"] else {}

    @staticmethod
    def _p_within(h, age, days):
        if days <= 0:
            return 0.0
        return float(1 - np.exp(-h[age:age + days].sum()))

    def p_event(self, lot, deadline):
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
        ha = self.approval_h[wage:wage + days]
        surv = np.exp(-np.concatenate([[0], np.cumsum(ha)]))
        p_appr_day = surv[:-1] * (1 - np.exp(-ha))
        return float(sum(p_appr_day[w] * self._p_within(h, 0, days - w - 1) for w in range(len(ha))))

    def supply_lots(self, rm, so):
        lots = []
        rc = self.rc[(self.rc.rm_code == rm) & (self.rc.so_id == so)]
        y = lambda v: self.yield_.get(v, 1.0)
        for r in rc[rc.checked_at.isna()].itertuples():
            lots.append(dict(key=r.receipt_id, event=r.receipt_id, kind="qc", qty=r.qty * y(r.vendor_id),
                             row=r._asdict(), po_id=r.po_id, order=0, rm=rm))
        for r in self.pol[(self.pol.rm_code == rm) & (self.pol.so_id == so)].itertuples():
            got = rc[rc.po_line_id == r.po_line_id]
            bal = r.qty - got.qty.sum()
            if bal <= 0:
                continue
            row = r._asdict()
            if len(got):
                row["first_grn"] = got.grn_date.min()
                lots.append(dict(key=r.po_line_id + "#bal", event=r.po_line_id + "#bal", kind="balance",
                                 qty=bal * y(r.vendor_id), row=row, po_id=r.po_id, order=1, rm=rm))
            else:
                lots.append(dict(key=r.po_line_id, event=r.po_id, kind="po", qty=bal * y(r.vendor_id),
                                 row=row, po_id=r.po_id, order=2 if r.approved else 3, rm=rm))
        lots.sort(key=lambda L: (L["order"], L["row"].get("created_at", self.t)))
        return lots

    def score_month(self, month):
        d, t = self.d, self.t
        plan, self.plan_version, self.plan_status = select_plan(d["production_plan"], month)
        cancelled = set(d["sales_orders"][d["sales_orders"].status == "cancelled"].so_id)
        excluded = plan[plan.so_id.isin(cancelled)]
        plan = plan[~plan.so_id.isin(cancelled)].sort_values(["build_date", "plan_line_id"])
        if self.p["plan_until"]:
            plan = plan[plan.build_date <= pd.Timestamp(self.p["plan_until"])]
        price = d["sales_order_lines"].groupby(["so_id", "fg_code"]).unit_price.mean()
        fg_med = d["sales_order_lines"].groupby("fg_code").unit_price.median()
        plan["price_missing"] = [(s, f) not in price.index for s, f in zip(plan.so_id, plan.fg_code)]
        plan["price"] = [price.get((s, f), fg_med.get(f)) for s, f in zip(plan.so_id, plan.fg_code)]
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
            rec = dict(plan_line_id=L.plan_line_id, build_date=L.build_date, so_id=L.so_id, fg_code=L.fg_code,
                       planned_qty=L.planned_qty, built_qty=take, price=L.price, price_missing=L.price_missing,
                       segments=[], expected_qty=float(take))
            if todo > 0:
                if L.fg_code in pending_fg:
                    bk = "bom:" + L.fg_code
                    self.event_meta.setdefault(bk, dict(event=bk, kind="bom_pending", po_id=None, vendor_id=None,
                                                        buyer_id=None, so_id=L.so_id, parts=set()))
                    rec["segments"] = [(todo, {bk: 0.0}, 0.0, "BOM not approved")]
                else:
                    month_end = pd.Timestamp(self.p["horizon_end"]) if self.p["horizon_end"] \
                        else pd.Period(month).end_time.normalize()
                    target = month_end if self.p["horizon"] == "month_end" else L.build_date
                    deadline = max(target - pd.Timedelta(days=self.p["ready_buffer_days"]), t)
                    rec.update(self._line(L, todo, deadline, bom_by_fg[L.fg_code], used, lots_cache))
            out.append(rec)
        return pd.DataFrame(out), excluded

    def _line(self, L, todo, deadline, bomf, used, lots_cache):
        """Split the line's units into segments; each segment needs a prefix of supply lots per part."""
        per_rm = []
        for b in bomf.itertuples():
            rm, q = b.rm_code, b.qty_per_fg
            if rm in self.pooled:
                continue
            key = (rm, L.so_id)
            free = self.stock.get(key, 0) - used[key]
            if key not in lots_cache:
                lots_cache[key] = self.supply_lots(rm, L.so_id)
            pts, cum, req = [(max(free, 0) / q, [])], free, []
            for lot in lots_cache[key]:
                cum += lot["qty"]
                req = req + [lot]
                pts.append((max(cum, 0) / q, list(req)))
            per_rm.append((rm, pts))
            used[key] += todo * q
        cuts = sorted({0.0, float(todo)} | {min(max(u, 0), todo) for _, pts in per_rm for u, _ in pts})
        segs, exp, pe_cache = [], 0.0, {}
        for lo, hi in zip(cuts[:-1], cuts[1:]):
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
                self.event_meta.setdefault(nk, dict(event=nk, kind="no_po", po_id=None, vendor_id=None,
                                                    buyer_id=None, so_id=L.so_id, parts=set(short)))
                segs.append((hi - lo, {nk: pc}, pc, "No PO yet for " + ", ".join(short)))
                exp += (hi - lo) * pc
                continue
            p = 1.0
            for ev, lot in events.items():
                if ev not in pe_cache:
                    pe_cache[ev] = self.p_event(lot, deadline)
                p *= pe_cache[ev]
                m = self.event_meta.setdefault(ev, dict(event=ev, kind=lot["kind"], po_id=lot["po_id"],
                                                        vendor_id=lot["row"].get("vendor_id"),
                                                        buyer_id=lot["row"].get("buyer_id"),
                                                        so_id=L.so_id, parts=set()))
                m["parts"].add(lot["rm"])
            segs.append((hi - lo, {ev: pe_cache[ev] for ev in sorted(events)}, p,
                         "waiting on supply" if events else "covered by stock"))
            exp += (hi - lo) * p
        return dict(segments=segs, expected_qty=L.planned_qty - todo + exp)


def chase_list(engine, df):
    """Rupees gained per event if that event were made certain, other events unchanged."""
    gain = defaultdict(float)
    for r in df.itertuples():
        for units, evs, p, _ in r.segments:
            if not evs:
                continue
            for ev, pe in evs.items():
                others = 1.0
                for e2, p2 in evs.items():
                    if e2 != ev:
                        others *= p2
                gain[ev] += units * r.price * (1 - pe) * others
    rows = []
    for ev, g in gain.items():
        if g <= 0:
            continue
        m = dict(engine.event_meta[ev])
        m["parts"] = sorted(m["parts"])
        m["value_gain"] = g
        rows.append(m)
    return pd.DataFrame(rows).sort_values("value_gain", ascending=False).reset_index(drop=True)


def select_plan(pp, month):
    """Plan for a month: its final version if one exists, else its latest draft version."""
    m = pp[pp.build_date.dt.to_period("M").astype(str) == month]
    if m.empty:
        raise ValueError(f"no plan lines for {month}")
    fin = m[m.plan_status == "final"]
    pick = fin if len(fin) else m
    version = sorted(pick.plan_version.unique())[-1]
    out = pick[pick.plan_version == version].copy()
    return out, version, out.plan_status.iloc[0]


def actual_month(d, month):
    a = d["production_actuals"]
    a = a[a.build_date.dt.to_period("M").astype(str) == month]
    return a.groupby(["so_id", "fg_code"]).built_qty.sum()


def backtest(d, as_of, month, params=None):
    e = Engine(d, as_of, params)
    df, exc = e.score_month(month)
    act = actual_month(d, month)
    g = df.groupby(["so_id", "fg_code"]).agg(planned=("planned_qty", "sum"), expected=("expected_qty", "sum"),
                                            price=("price", "first"))
    g["actual"] = [min(act.get(k, 0), p) for k, p in zip(g.index, g.planned)]
    s = dict(pred_qty=g.expected.sum() / g.planned.sum(), act_qty=g.actual.sum() / g.planned.sum(),
             pred_val=(g.expected * g.price).sum() / (g.planned * g.price).sum(),
             act_val=(g.actual * g.price).sum() / (g.planned * g.price).sum())
    g["pf"], g["af"] = g.expected / g.planned, g.actual / g.planned
    s["mae_pair"] = (g.pf - g.af).abs().mean()
    s["brier_pair"] = ((g.pf - g.af) ** 2).mean()
    return e, df, g, s


if __name__ == "__main__":
    root, as_of, month = sys.argv[1], sys.argv[2], sys.argv[3]
    d = load(root)
    e, df, g, s = backtest(d, as_of, month)
    print("snapshot anchor:", e.snapshot_used.date())
    print({k: round(float(v), 3) for k, v in s.items()})
    g["bucket"] = pd.cut(g.pf, [-0.01, 0.2, 0.4, 0.6, 0.8, 0.95, 1.0])
    print(g.groupby("bucket", observed=True).agg(pairs=("pf", "size"), planned=("planned", "sum"),
                                                 predicted=("pf", "mean"), actual=("af", "mean")).round(3).to_string())
