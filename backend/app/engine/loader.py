from pathlib import Path

import numpy as np
import pandas as pd
from sqlalchemy.engine import Engine as SAEngine

TABLE_STEMS = (
    "bom",
    "customers",
    "inventory_snapshots",
    "people",
    "production_actuals",
    "production_plan",
    "products",
    "purchase_order_lines",
    "purchase_orders",
    "quality_checks",
    "receipts",
    "sales_order_lines",
    "sales_orders",
    "vendors",
)

BONUS_STEMS = ("value_chain_inbox",)

DATE_COLS = {
    "inventory_snapshots": ["snapshot_date"],
    "production_actuals": ["build_date"],
    "production_plan": ["build_date"],
    "receipts": ["gate_date", "grn_date"],
    "purchase_order_lines": ["promised_date"],
    "sales_orders": ["due_date", "created_at"],
    "purchase_orders": ["created_at", "approved_at"],
    "quality_checks": ["checked_at"],
}


def type_tables(raw: dict[str, pd.DataFrame]) -> dict[str, pd.DataFrame]:
    d: dict[str, pd.DataFrame] = {}
    for name, frame in raw.items():
        df = frame.copy()
        for col in df.columns:
            if df[col].dtype == object:
                df[col] = df[col].where(df[col].notna(), np.nan)
                df[col] = df[col].astype(pd.StringDtype(na_value=np.nan))
        d[name] = df

    raw_pol_dups: list[str] = []
    raw_pol_count = 0
    if "purchase_order_lines" in d:
        raw_pol_count = len(d["purchase_order_lines"])
        dup_mask = d["purchase_order_lines"].duplicated("po_line_id")
        raw_pol_dups = d["purchase_order_lines"].loc[dup_mask, "po_line_id"].astype(str).tolist()
        d["purchase_order_lines"] = d["purchase_order_lines"].drop_duplicates("po_line_id")

    for name, cols in DATE_COLS.items():
        if name in d:
            for col in cols:
                d[name][col] = pd.to_datetime(d[name][col])

    if "inventory_snapshots" in d:
        d["inventory_snapshots"]["so_id"] = d["inventory_snapshots"].so_id.fillna("FREE")

    if "purchase_order_lines" in d:
        d["purchase_order_lines"].attrs["raw_row_count"] = raw_pol_count
        d["purchase_order_lines"].attrs["duplicate_po_line_ids"] = raw_pol_dups

    return d


def load_csv(root: str | Path) -> dict[str, pd.DataFrame]:
    base = Path(root)
    tables_dir = base / "tables"
    if not tables_dir.is_dir():
        raise FileNotFoundError(
            "data/ not found. Put the pack's data folder at ./data (see README)"
        )
    raw: dict[str, pd.DataFrame] = {}
    for stem in TABLE_STEMS:
        p = tables_dir / f"{stem}.csv"
        if not p.is_file():
            raise FileNotFoundError(
                f"data/ not found. Put the pack's data folder at ./data (missing tables/{stem}.csv)"
            )
        raw[stem] = pd.read_csv(p)
    bonus_dir = base / "bonus"
    for stem in BONUS_STEMS:
        p = bonus_dir / f"{stem}.csv"
        if p.is_file():
            raw[stem] = pd.read_csv(p)
    return type_tables(raw)


def load_db(sa_engine: SAEngine) -> dict[str, pd.DataFrame]:
    raw: dict[str, pd.DataFrame] = {}
    with sa_engine.connect() as conn:
        for stem in (*TABLE_STEMS, *BONUS_STEMS):
            raw[stem] = pd.read_sql_table(f"raw_{stem}", conn)
    return type_tables(raw)
