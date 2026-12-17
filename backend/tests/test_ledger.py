def test_snapshot_ledger(d):
    inv = d["inventory_snapshots"]
    pooled = set(inv[inv.so_id == "FREE"].rm_code)
    tracked_pegged = set(inv.rm_code) - pooled

    qc_full = (
        d["quality_checks"]
        .merge(d["receipts"][["receipt_id", "po_line_id"]], on="receipt_id")
        .merge(d["purchase_order_lines"][["po_line_id", "po_id", "rm_code"]], on="po_line_id")
        .merge(d["purchase_orders"][["po_id", "so_id"]], on="po_id")
    )
    qc_full = qc_full[qc_full.rm_code.isin(tracked_pegged)].copy()
    qc_full["checked_day"] = qc_full.checked_at.dt.normalize()

    bom_pegged = d["bom"][d["bom"].rm_code.isin(tracked_pegged)][["fg_code", "rm_code", "qty_per_fg"]]
    act = d["production_actuals"]

    snap_dates = sorted(inv.snapshot_date.unique())
    total_pairs = 0
    exact_matches = 0

    for s0, s1 in zip(snap_dates[:-1], snap_dates[1:], strict=True):
        base = (
            inv[(inv.snapshot_date == s0) & inv.rm_code.isin(tracked_pegged)]
            .groupby(["rm_code", "so_id"])
            .qty_usable.sum()
        )
        target = (
            inv[(inv.snapshot_date == s1) & inv.rm_code.isin(tracked_pegged)]
            .groupby(["rm_code", "so_id"])
            .qty_usable.sum()
        )
        add = (
            qc_full[(qc_full.checked_day >= s0) & (qc_full.checked_day < s1)]
            .groupby(["rm_code", "so_id"])
            .qty_passed.sum()
        )
        builds = act[(act.build_date >= s0) & (act.build_date < s1)].merge(bom_pegged, on="fg_code")
        sub = (builds.built_qty * builds.qty_per_fg).groupby([builds.rm_code, builds.so_id]).sum()

        idx = base.index.union(target.index).union(add.index).union(sub.index)
        pred = (
            base.reindex(idx, fill_value=0)
            + add.reindex(idx, fill_value=0)
            - sub.reindex(idx, fill_value=0)
        )
        actual = target.reindex(idx, fill_value=0)

        total_pairs += len(idx)
        exact_matches += int((pred == actual).sum())

    assert total_pairs == 13807
    assert exact_matches >= 13800
