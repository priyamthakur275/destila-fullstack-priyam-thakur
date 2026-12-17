import pandas as pd

from app.engine.score import Engine


def actual_month(d: dict[str, pd.DataFrame], month: str) -> pd.Series:
    a = d["production_actuals"]
    a = a[a.build_date.dt.to_period("M").astype(str) == month]
    return a.groupby(["so_id", "fg_code"]).built_qty.sum()


def fit_late_cover(d: dict[str, pd.DataFrame], as_of: str | pd.Timestamp) -> dict[str, object]:
    t = pd.Timestamp(as_of)
    pp = d["production_plan"]
    fin = pp[pp.plan_status == "final"]
    months = sorted(fin.build_date.dt.to_period("M").astype(str).unique())
    closed = [m for m in months if pd.Period(m, freq="M").end_time.normalize() < t]
    if not closed:
        return {"late_cover_rate": 0.25, "fitted_on": [], "errors": {}}

    inv_dates = d["inventory_snapshots"].snapshot_date
    month_stats = []
    for m in closed:
        m_first = pd.Period(m, freq="M").start_time.normalize()
        if (inv_dates <= m_first).any():
            anchor = m_first
        else:
            anchor = inv_dates[inv_dates.dt.to_period("M").astype(str) == m].min()

        df0, _ = Engine(d, anchor, params={"late_cover_rate": 0.0}).score_month(m)
        df1, _ = Engine(d, anchor, params={"late_cover_rate": 1.0}).score_month(m)

        g0 = df0.groupby(["so_id", "fg_code"]).agg(
            planned=("planned_qty", "sum"),
            pred0=("expected_qty", "sum"),
        )
        pred1 = df1.groupby(["so_id", "fg_code"])["expected_qty"].sum()
        act = actual_month(d, m)
        actual_capped = sum(min(act.get(k, 0), p) for k, p in g0["planned"].items())

        month_stats.append((float(g0["pred0"].sum()), float(pred1.sum()), float(actual_capped)))

    grid = [round(i * 0.05, 2) for i in range(21)]
    errors: dict[float, float] = {}
    best_c = 0.25
    best_err = float("inf")
    for c in grid:
        err = sum(abs((p0 + c * (p1 - p0)) - act_cap) for p0, p1, act_cap in month_stats)
        errors[c] = float(err)
        if err < best_err - 1e-12:
            best_err = err
            best_c = c

    return {"late_cover_rate": best_c, "fitted_on": closed, "errors": errors}


def cached_fit_late_cover(d: dict[str, pd.DataFrame], as_of: str | pd.Timestamp) -> dict[str, object]:
    t = pd.Timestamp(as_of)
    cache = d["production_plan"].attrs.setdefault("_late_cover_cache", {})
    key = t.strftime("%Y-%m-%d")
    if key not in cache:
        cache[key] = fit_late_cover(d, t)
    return cache[key]


def backtest(
    d: dict[str, pd.DataFrame],
    as_of: str | pd.Timestamp,
    month: str,
    params: dict[str, object] | None = None,
) -> tuple[Engine, pd.DataFrame, pd.DataFrame, dict[str, float]]:
    e = Engine(d, as_of, params)
    df, _ = e.score_month(month)
    if df.empty:
        raise ValueError(f"no plan lines for {month}")
    act = actual_month(d, month)
    g = df.groupby(["so_id", "fg_code"]).agg(
        planned=("planned_qty", "sum"),
        expected=("expected_qty", "sum"),
        price=("price", "first"),
    )
    g["actual"] = [min(act.get(k, 0), p) for k, p in zip(g.index, g.planned, strict=True)]
    s = dict(
        pred_qty=g.expected.sum() / g.planned.sum(),
        act_qty=g.actual.sum() / g.planned.sum(),
        pred_val=(g.expected * g.price).sum() / (g.planned * g.price).sum(),
        act_val=(g.actual * g.price).sum() / (g.planned * g.price).sum(),
    )
    g["pf"], g["af"] = g.expected / g.planned, g.actual / g.planned
    s["mae_pair"] = (g.pf - g.af).abs().mean()
    s["brier_pair"] = ((g.pf - g.af) ** 2).mean()
    return e, df, g, s
