import pandas as pd


def compute_data_issues(d: dict[str, pd.DataFrame], engine) -> list[dict]:
    inbox = d["value_chain_inbox"]
    pol = d["purchase_order_lines"]
    po = d["purchase_orders"]
    act = d["production_actuals"]
    bom = d["bom"]
    inv = d["inventory_snapshots"]
    pp = d["production_plan"]
    so = d["sales_orders"]
    sol = d["sales_order_lines"]
    rec = d["receipts"]
    qc = d["quality_checks"]

    # D1: Inbox value_at_risk repeated per part row
    naive_var = float(inbox["value_at_risk"].sum())
    dedup_var = float(inbox.drop_duplicates(["so_id", "fg_code", "build_date"])["value_at_risk"].sum())
    dup_triples = (
        inbox.groupby(["so_id", "fg_code", "build_date"])
        .size()
        .loc[lambda s: s > 1]
        .index[:4]
    )
    d1_examples = [
        f"{s} · {f} · {pd.Timestamp(b).day} {pd.Timestamp(b).strftime('%b')}"
        for s, f, b in dup_triples
    ]

    # D2: Duplicate po_line_id rows in raw purchase_order_lines
    raw_dups = list(pol.attrs.get("duplicate_po_line_ids", []))

    # D3: Exact duplicate rows in production_actuals
    act_dups = act[act.duplicated()]
    act_dups_unique = act_dups.drop_duplicates(["build_date", "so_id", "fg_code"])
    d3_examples = [
        f"{r.so_id} · {r.fg_code} · {r.build_date.day} {r.build_date.strftime('%b')}"
        for r in act_dups_unique.head(5).itertuples()
    ]

    # D4: Approved BOM parts never in inventory_snapshots
    inv_rms = set(inv["rm_code"])
    approved_rms = set(bom[bom["bom_status"] == "approved"]["rm_code"])
    untracked_approved = sorted(approved_rms - inv_rms)
    inb_d4 = inbox[inbox["rm_code"].isin(untracked_approved)]
    d4_covered = sum(
        float(engine.stock.get((r.rm_code, r.so_id), 0)) >= float(r.qty_needed)
        for r in inb_d4.itertuples()
    )

    # D5: Absence of snapshot on back-test date (2026-11-01) and current as_of
    snap_dates = set(inv["snapshot_date"])
    nov1_ts = pd.Timestamp("2026-11-01")
    nov1_has = nov1_ts in snap_dates
    nov1_anchor_ts = inv[inv["snapshot_date"] <= nov1_ts]["snapshot_date"].max()
    nov1_anchor = nov1_anchor_ts.strftime("%Y-%m-%d")
    as_of_has = engine.t in snap_dates
    as_of_anchor = engine.snapshot_used.strftime("%Y-%m-%d")
    d5_examples = [
        f"{nov1_ts.day} {nov1_ts.strftime('%b')} \u2192 {nov1_anchor_ts.day} {nov1_anchor_ts.strftime('%b')}",
        f"{engine.t.day} {engine.t.strftime('%b')} \u2192 {engine.snapshot_used.day} {engine.snapshot_used.strftime('%b')}",
    ]

    # D6: Final-plan lines on cancelled orders
    cancelled_ids = set(so[so["status"] == "cancelled"]["so_id"])
    fp_canc = pp[(pp["plan_status"] == "final") & pp["so_id"].isin(cancelled_ids)]
    d6_examples = [f"{r.plan_line_id} ({r.so_id})" for r in fp_canc.head(5).itertuples()]

    # D7: Plan (so, fg) pairs with no sales_order_line
    active_plan = pp[~pp["so_id"].isin(cancelled_ids)]
    plan_pairs = set(zip(active_plan["so_id"], active_plan["fg_code"], strict=True))
    sol_pairs = set(zip(sol["so_id"], sol["fg_code"], strict=True))
    missing_sol_pairs = sorted(plan_pairs - sol_pairs)
    d7_examples = [f"{s}/{f}" for s, f in missing_sol_pairs[:5]]

    # D8: Empty gate dates and GRN before gate
    empty_gate = rec[rec["gate_date"].isna()]
    grn_lt_gate = rec[rec["gate_date"].notna() & (rec["grn_date"] < rec["gate_date"])]
    d8_examples = [str(x) for x in grn_lt_gate["receipt_id"].head(5).tolist()]

    # D9: Receipts with no QC
    no_qc = rec[~rec["receipt_id"].isin(qc["receipt_id"])]
    d9_examples = [str(x) for x in no_qc["receipt_id"].head(5).tolist()]

    # D10: Lines where sum(receipts) > ordered qty
    rec_totals = rec.groupby("po_line_id")["qty"].sum()
    over_rec = pol[pol["po_line_id"].map(rec_totals).fillna(0) > pol["qty"]]
    d10_examples = [str(x) for x in over_rec["po_line_id"].head(5).tolist()]

    # D11: Orders due before created
    due_before = so[so["due_date"] < so["created_at"].dt.normalize()]
    d11_examples = [str(x) for x in due_before["so_id"].head(5).tolist()]

    # D12: Pegged (rm, so) pairs with snapshot stock > 0 but no QC pass ever
    pooled = set(inv[inv["so_id"] == "FREE"]["rm_code"])
    pos_inv = inv[(~inv["rm_code"].isin(pooled)) & (inv["qty_usable"] > 0)]
    inv_pos_pairs = set(zip(pos_inv["rm_code"], pos_inv["so_id"], strict=True))
    qc_pos = (
        rec.merge(qc[qc["qty_passed"] > 0], on="receipt_id")
        .merge(pol[["po_line_id", "po_id", "rm_code"]], on="po_line_id")
        .merge(po[["po_id", "so_id"]], on="po_id")
    )
    qc_pass_pairs = set(zip(qc_pos["rm_code"], qc_pos["so_id"], strict=True))
    phantom_pairs = sorted(inv_pos_pairs - qc_pass_pairs)
    d12_examples = [f"{rm}/{s}" for rm, s in phantom_pairs[:8]]

    # D13: Raw row counts vs spec (2,205 receipts and 2,181 quality_checks)
    rec_count = int(len(rec))
    qc_count = int(len(qc))

    # D14: Lines where qty_received column != receipts known at as_of
    known_rec_totals = rec[rec["grn_date"] < engine.t].groupby("po_line_id")["qty"].sum()
    known_pol = engine.pol
    d14_diff = known_pol[
        known_pol["qty_received"] != known_pol["po_line_id"].map(known_rec_totals).fillna(0)
    ]
    d14_examples = [str(x) for x in d14_diff["po_line_id"].head(5).tolist()]

    # D15: Currency distribution
    curr_dist = {str(k): int(v) for k, v in po["currency"].value_counts().items()}
    non_inr = po[po["currency"] != "INR"]["po_id"].head(5).astype(str).tolist()

    return [
        {
            "id": "D1",
            "title": "Inbox value at risk repeated on every part row",
            "count": {"naive": naive_var, "deduplicated": dedup_var},
            "examples": d1_examples,
            "rule": "Count value at risk once per order, product, and build date",
            "where_shown": "Value Chain Inbox summary and row badges",
        },
        {
            "id": "D2",
            "title": "Exact duplicate lines in purchase orders",
            "count": int(len(raw_dups)),
            "examples": raw_dups[:5],
            "rule": "Deduplicate on PO line ID before any join",
            "where_shown": "Data loader and PO detail view",
        },
        {
            "id": "D3",
            "title": "Exact duplicate build rows in production actuals",
            "count": int(len(act_dups)),
            "examples": d3_examples,
            "rule": "Keep all rows: real production batches confirmed by stock ledger",
            "where_shown": "Stock ledger and monthly built credit",
        },
        {
            "id": "D4",
            "title": "Approved BOM parts missing from stock snapshots",
            "count": {
                "parts": int(len(untracked_approved)),
                "inbox_rows": int(len(inb_d4)),
                "ledger_covered": int(d4_covered),
            },
            "examples": untracked_approved,
            "rule": "Reconstruct stock from cumulative QC passed minus BOM consumption",
            "where_shown": "Product parts breakdown and Inbox stock mismatch badge",
        },
        {
            "id": "D5",
            "title": "Missing stock snapshot on cutoff date",
            "count": {
                "backtest_date": "2026-11-01",
                "backtest_has_snapshot": bool(nov1_has),
                "backtest_anchor": nov1_anchor,
                "as_of": engine.t.strftime("%Y-%m-%d"),
                "as_of_has_snapshot": bool(as_of_has),
                "as_of_anchor": as_of_anchor,
            },
            "examples": d5_examples,
            "rule": "Roll forward ledger from latest snapshot up to cutoff without look-ahead",
            "where_shown": "Context header and Back-test screen",
        },
        {
            "id": "D6",
            "title": "Final-plan lines on cancelled sales orders",
            "count": int(len(fp_canc)),
            "examples": d6_examples,
            "rule": "Exclude cancelled orders from readiness denominator and list excluded lines",
            "where_shown": "Month overview and Data issues panel",
        },
        {
            "id": "D7",
            "title": "Planned order product with no sales-order line",
            "count": int(len(missing_sol_pairs)),
            "examples": d7_examples,
            "rule": "Use product median unit price, flag as estimated, and flag order check in chase list",
            "where_shown": "Order detail, Product detail, and Chase list",
        },
        {
            "id": "D8",
            "title": "Empty gate dates and GRNs recorded before gate date",
            "count": {
                "empty_gate_dates": int(len(empty_gate)),
                "grn_before_gate": int(len(grn_lt_gate)),
            },
            "examples": d8_examples,
            "rule": "Use GRN date as the authoritative arrival date",
            "where_shown": "PO receipts timeline and arrival rate model",
        },
        {
            "id": "D9",
            "title": "Recent receipts with no quality check record yet",
            "count": int(len(no_qc)),
            "examples": d9_examples,
            "rule": "Treat as genuinely in quality check (IQC queue), weighted by vendor yield",
            "where_shown": "Product supply, PO detail, and Chase list",
        },
        {
            "id": "D10",
            "title": "PO lines over-received above ordered quantity",
            "count": int(len(over_rec)),
            "examples": d10_examples,
            "rule": "Accept actual passed receipts into usable stock; open balance floors at 0",
            "where_shown": "PO line detail",
        },
        {
            "id": "D11",
            "title": "Sales orders with due date earlier than creation date",
            "count": int(len(due_before)),
            "examples": d11_examples,
            "rule": "Flag anomaly on order header without altering plan readiness",
            "where_shown": "Order detail header and Data issues panel",
        },
        {
            "id": "D12",
            "title": "Positive snapshot stock with no prior QC pass record",
            "count": int(len(phantom_pairs)),
            "examples": d12_examples,
            "rule": "Keep snapshot usable stock value and flag unrecorded receipt",
            "where_shown": "Product parts breakdown and Data issues panel",
        },
        {
            "id": "D13",
            "title": "Table row counts differ from pack documentation header",
            "count": {
                "receipts": rec_count,
                "receipts_spec": 2205,
                "quality_checks": qc_count,
                "quality_checks_spec": 2181,
            },
            "examples": [f"receipts: {rec_count} vs 2205", f"quality_checks: {qc_count} vs 2181"],
            "rule": "Report actual loaded row counts transparently",
            "where_shown": "Health check and Data issues panel",
        },
        {
            "id": "D14",
            "title": "PO line received column reflects future state at historical cutoffs",
            "count": int(len(d14_diff)),
            "examples": d14_examples,
            "rule": "Recompute received quantity strictly from receipts before cutoff date",
            "where_shown": "PO detail and historical back-test",
        },
        {
            "id": "D15",
            "title": "Mixed billing currencies across 1,558 purchase order headers",
            "count": curr_dist,
            "examples": non_inr,
            "rule": "Display currency for supplier context only; unit prices are already in INR",
            "where_shown": "PO detail header",
        },
    ]
