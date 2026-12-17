from collections.abc import Sequence

import numpy as np
import pandas as pd


def band_hazard(
    start: pd.Series,
    end: pd.Series,
    observed: pd.Series,
    t: pd.Timestamp,
    bands: Sequence[int],
) -> np.ndarray:
    """Piecewise-constant daily hazard per age band from (start, end-or-t, observed) intervals."""
    dur = (end.where(observed, t) - start).dt.days.clip(lower=0).to_numpy()
    obs = observed.to_numpy()
    edges = list(bands) + [10 ** 6]
    out = []
    for lo, hi in zip(edges[:-1], edges[1:], strict=True):
        expo = np.clip(np.minimum(dur, hi) - lo, 0, None).sum()
        ev = (obs & (dur >= lo) & (dur < hi)).sum()
        out.append(ev / expo if expo > 0 else 0.0)
    return np.array(out)


def daily_hazards(h: np.ndarray, bands: Sequence[int], horizon: int) -> np.ndarray:
    idx = np.searchsorted(np.array(bands), np.arange(horizon), side="right") - 1
    return h[idx]


def fit_models(
    po: pd.DataFrame,
    pol_all: pd.DataFrame,
    rc: pd.DataFrame,
    t: pd.Timestamp,
    p: dict[str, object],
) -> tuple[
    dict[str, np.ndarray],
    dict[str, float],
    np.ndarray,
    np.ndarray,
    dict[str, float],
]:
    b, H = p["age_bands"], p["horizon_days"]
    pol = pol_all[pol_all.approved].copy()
    pol["first_grn"] = pol.po_line_id.map(rc.groupby("po_line_id").grn_date.min())
    pol["a"] = pol.approved_at.dt.normalize()
    obs = pol.first_grn.notna()
    lane_h = {
        ln: daily_hazards(band_hazard(g.a, g.first_grn, obs[g.index], t, b), b, H)
        for ln, g in pol.groupby("lane")
    }
    vendor_factor = {}
    if p["use_vendor_factor"]:
        k = p["vendor_shrink_k"]
        for v, g in pol.groupby("vendor_id"):
            h = lane_h[g.lane.iloc[0]]
            dur = (g.first_grn.where(obs[g.index], t) - g.a).dt.days.clip(lower=0).to_numpy()
            expected = sum(h[: min(x, H)].sum() for x in dur)
            events = obs[g.index].sum()
            vendor_factor[v] = (events + k) / (expected + k)
    gr = rc.groupby("po_line_id").agg(
        n=("grn_date", "size"),
        g0=("grn_date", "min"),
        g1=("grn_date", "max"),
        q=("qty", "sum"),
    )
    gr = gr.join(pol_all.set_index("po_line_id").qty.rename("ordered"))
    split = gr[(gr.n >= 2) | (gr.q < gr.ordered)]
    balance_h = daily_hazards(band_hazard(split.g0, split.g1, split.n >= 2, t, b), b, H)
    approval_h = daily_hazards(
        band_hazard(po.created_at.dt.normalize(), po.approved_at.dt.normalize(), po.approved, t, b),
        b,
        H,
    )
    q = rc[rc.checked_at.notna()].groupby("vendor_id")[["qty_passed", "qty_rejected"]].sum()
    yield_ = (q.qty_passed / (q.qty_passed + q.qty_rejected)).to_dict() if p["use_yield"] else {}
    return lane_h, vendor_factor, balance_h, approval_h, yield_
