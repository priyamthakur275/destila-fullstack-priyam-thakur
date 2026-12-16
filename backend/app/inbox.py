import pandas as pd

STAGE_NAMES = [
    "BOM not approved",
    "PO not raised",
    "PO awaiting approval",
    "PO raised (with supplier)",
    "Partly received",
    "In quality check",
    "Received, short",
]

STAGE_ORDER = {name: idx for idx, name in enumerate(STAGE_NAMES, start=1)}
SEVERITY_ORDER = ["Critical", "Warning", "Watch"]
OWNER_OVERLAP_NOTE = "Orders can involve several owners, so owner totals overlap."
BY_OWNER_NOTE = "Each product's value is counted once, under the person holding its furthest-behind part."


def _clean_val(v):
    if v is None or pd.isna(v):
        return None
    if isinstance(v, (int, bool, str)):
        return v
    if isinstance(v, float):
        return v
    if hasattr(v, "item"):
        return v.item()
    return str(v)


def build_inbox_payload(d: dict[str, pd.DataFrame], engine) -> dict:
    inbox = d["value_chain_inbox"].copy()

    first_occurrence = ~inbox.duplicated(["so_id", "fg_code", "build_date"], keep="first")

    rows: list[dict] = []
    usable_mismatch_count = 0

    for idx, r in enumerate(inbox.itertuples(index=False), start=1):
        rec = {col: _clean_val(getattr(r, col)) for col in inbox.columns}
        rm = str(r.rm_code)
        so = str(r.so_id)
        stage = str(r.stage)

        var_missing = pd.isna(r.value_at_risk)
        is_first = bool(first_occurrence.iloc[idx - 1])

        if rm in engine.pooled:
            ledger_usable = None
        else:
            ledger_usable = float(engine.stock.get((rm, so), 0))

        is_mismatch = bool(
            (rm in engine.untracked)
            and (ledger_usable is not None)
            and (ledger_usable >= float(r.qty_needed))
        )
        if is_mismatch:
            usable_mismatch_count += 1

        rec["row_id"] = idx
        rec["stage_order"] = int(STAGE_ORDER.get(stage, 99))
        rec["var_counted"] = is_first
        rec["ledger_usable"] = ledger_usable
        rec["usable_mismatch"] = is_mismatch
        rec["value_at_risk_missing"] = bool(var_missing)
        rows.append(rec)

    df_rows = pd.DataFrame(rows)
    counted_df = df_rows[df_rows["var_counted"]]
    total_var = float(counted_df["value_at_risk"].fillna(0.0).sum())

    # Deduplicated value at risk per order (for owner overlap totals)
    order_var = counted_df.groupby("so_id")["value_at_risk"].apply(lambda s: float(s.fillna(0.0).sum())).to_dict()

    by_stage = []
    for st in STAGE_NAMES:
        sub = df_rows[df_rows["stage"] == st]
        sub_counted = sub[sub["var_counted"]]
        by_stage.append(
            {
                "stage": st,
                "stage_order": STAGE_ORDER[st],
                "rows": int(len(sub)),
                "distinct_orders": int(sub["so_id"].nunique()),
                "value_at_risk": float(sub_counted["value_at_risk"].fillna(0.0).sum()),
            }
        )

    sev_present = [s for s in SEVERITY_ORDER if s in set(df_rows["severity"].dropna())]
    for s in sorted(df_rows["severity"].dropna().unique()):
        if s not in sev_present:
            sev_present.append(s)

    by_severity = []
    for sev in sev_present:
        sub = df_rows[df_rows["severity"] == sev]
        by_severity.append(
            {
                "severity": str(sev),
                "rows": int(len(sub)),
                "distinct_orders": int(sub["so_id"].nunique()),
            }
        )

    by_owner = []
    bottleneck_rows = (
        df_rows.assign(_neg_days=-df_rows["days_in_stage"].fillna(0))
        .sort_values(["stage_order", "_neg_days", "row_id"])
        .drop_duplicates(["so_id", "fg_code", "build_date"], keep="first")
    )
    bottleneck_var = (
        bottleneck_rows.groupby("owner")["value_at_risk"]
        .apply(lambda s: float(s.fillna(0.0).sum()))
        .to_dict()
    )
    for owner, sub in df_rows.groupby("owner", dropna=True):
        touched_orders = sorted(sub["so_id"].unique())
        owner_orders_var = float(sum(order_var.get(so, 0.0) for so in touched_orders))
        by_owner.append(
            {
                "owner": str(owner),
                "rows": int(len(sub)),
                "critical_rows": int((sub["severity"] == "Critical").sum()),
                "distinct_orders": int(len(touched_orders)),
                "bottleneck_value_at_risk": float(bottleneck_var.get(owner, 0.0)),
                "touched_value_at_risk": owner_orders_var,
            }
        )
    by_owner.sort(key=lambda x: (-x["bottleneck_value_at_risk"], -x["rows"], x["owner"]))

    by_customer = []
    for cust, sub in df_rows.groupby("customer", dropna=True):
        sub_counted = sub[sub["var_counted"]]
        c_var = float(sub_counted["value_at_risk"].fillna(0.0).sum())
        by_customer.append(
            {
                "customer": str(cust),
                "rows": int(len(sub)),
                "distinct_orders": int(sub["so_id"].nunique()),
                "value_at_risk": c_var,
            }
        )
    by_customer.sort(key=lambda x: (-x["value_at_risk"], x["customer"]))

    facets = {
        "customer": sorted(str(x) for x in df_rows["customer"].dropna().unique()),
        "stage": [st for st in STAGE_NAMES if st in set(df_rows["stage"].dropna())],
        "owner": sorted(str(x) for x in df_rows["owner"].dropna().unique()),
        "severity": [str(s) for s in sev_present],
        "root_cause": sorted(str(x) for x in df_rows["root_cause"].dropna().unique()),
        "vendor": sorted(str(x) for x in df_rows["vendor"].dropna().unique()),
    }

    summary = {
        "totals": {
            "rows": int(len(rows)),
            "distinct_orders": int(df_rows["so_id"].nunique()),
            "value_at_risk": total_var,
            "usable_mismatch_rows": int(usable_mismatch_count),
        },
        "by_stage": by_stage,
        "by_severity": by_severity,
        "by_owner": by_owner,
        "note": OWNER_OVERLAP_NOTE,
        "by_owner_note": BY_OWNER_NOTE,
        "by_customer": by_customer,
    }

    return {
        "rows": rows,
        "summary": summary,
        "facets": facets,
    }
