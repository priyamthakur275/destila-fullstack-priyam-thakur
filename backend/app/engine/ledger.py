import pandas as pd


def compute_stock(
    d: dict[str, pd.DataFrame],
    t: pd.Timestamp,
    rc: pd.DataFrame,
    act: pd.DataFrame,
) -> tuple[dict[tuple[str, str], float], set[str], set[str], pd.Timestamp]:
    inv = d["inventory_snapshots"]
    s0 = inv[inv.snapshot_date <= t].snapshot_date.max()
    base = inv[inv.snapshot_date == s0].groupby(["rm_code", "so_id"]).qty_usable.sum()
    bom = d["bom"][["fg_code", "rm_code", "qty_per_fg"]]
    passed = rc[rc.checked_at.notna()]
    add = passed[passed.checked_at.dt.normalize() >= s0].groupby(["rm_code", "so_id"]).qty_passed.sum()
    a = act[act.build_date >= s0].merge(bom, on="fg_code")
    sub = (a.built_qty * a.qty_per_fg).groupby([a.rm_code, a.so_id]).sum()
    idx = base.index.union(add.index).union(sub.index)
    st = base.reindex(idx, fill_value=0) + add.reindex(idx, fill_value=0) - sub.reindex(idx, fill_value=0)
    untracked = set(d["bom"].rm_code) - set(inv.rm_code)
    aa = act.merge(bom, on="fg_code")
    aa = aa[aa.rm_code.isin(untracked)]
    led = passed[passed.rm_code.isin(untracked)].groupby(["rm_code", "so_id"]).qty_passed.sum().sub(
        (aa.built_qty * aa.qty_per_fg).groupby([aa.rm_code, aa.so_id]).sum(), fill_value=0
    )
    st = pd.concat([st[~st.index.get_level_values(0).isin(untracked)], led])
    stock = st.clip(lower=0).to_dict()
    pooled = set(inv[inv.so_id == "FREE"].rm_code)
    return stock, untracked, pooled, s0
