from app.engine.score import Engine


def actual_month(d, month):
    a = d["production_actuals"]
    a = a[a.build_date.dt.to_period("M").astype(str) == month]
    return a.groupby(["so_id", "fg_code"]).built_qty.sum()


def backtest(d, as_of, month, params=None):
    e = Engine(d, as_of, params)
    df, exc = e.score_month(month)
    act = actual_month(d, month)
    g = df.groupby(["so_id", "fg_code"]).agg(
        planned=("planned_qty", "sum"),
        expected=("expected_qty", "sum"),
        price=("price", "first"),
    )
    g["actual"] = [min(act.get(k, 0), p) for k, p in zip(g.index, g.planned)]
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
