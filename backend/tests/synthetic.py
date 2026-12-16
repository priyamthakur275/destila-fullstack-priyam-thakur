import pandas as pd

from app.engine.loader import type_tables


def make_synthetic(
    stock: dict[str, float] | None = None,
    po_rows: list[dict] | None = None,
    po_line_rows: list[dict] | None = None,
    planned_qty: int = 100,
    build_date: str = "2026-11-20",
    unit_price: float = 1000.0,
    receipt_rows: list[dict] | None = None,
    qc_rows: list[dict] | None = None,
    actual_rows: list[dict] | None = None,
    include_history: bool = True,
) -> dict[str, pd.DataFrame]:
    stock = dict(stock or {})

    customers = pd.DataFrame(
        [{"customer_id": "C01", "name": "Synthetic Retail", "segment": "Retail chain"}]
    )
    vendors = pd.DataFrame(
        [{"vendor_id": "V01", "name": "Synthetic Domestic Vendor", "country": "India", "lane": "Domestic"}]
    )
    people = pd.DataFrame(
        [
            {"person_id": "P07", "name": "Purchase Head", "department": "Procurement", "role": "Purchase head"},
            {"person_id": "P08", "name": "Buyer One", "department": "Procurement", "role": "Buyer"},
            {"person_id": "P13", "name": "IQC Inspector", "department": "Quality", "role": "IQC inspector"},
        ]
    )
    products = pd.DataFrame(
        [
            {"product_code": "FG-1", "name": "Synthetic FG", "type": "FG", "category": "Chimney", "uom": "pcs"},
            {"product_code": "RM-A", "name": "Part A", "type": "RM", "category": "Electronics", "uom": "pcs"},
            {"product_code": "RM-B", "name": "Part B", "type": "RM", "category": "Motor", "uom": "pcs"},
        ]
    )
    bom = pd.DataFrame(
        [
            {"fg_code": "FG-1", "rm_code": "RM-A", "qty_per_fg": 1, "bom_version": 1, "bom_status": "approved"},
            {"fg_code": "FG-1", "rm_code": "RM-B", "qty_per_fg": 1, "bom_version": 1, "bom_status": "approved"},
        ]
    )
    sales_orders = pd.DataFrame(
        [
            {
                "so_id": "SO-1",
                "customer_id": "C01",
                "created_at": "2026-10-01 10:00",
                "due_date": "2026-11-28",
                "salesperson_id": "P08",
                "status": "confirmed",
            }
        ]
    )
    sales_order_lines = pd.DataFrame(
        [
            {
                "so_line_id": "SO-1-L1",
                "so_id": "SO-1",
                "fg_code": "FG-1",
                "qty": planned_qty,
                "unit_price": float(unit_price),
            }
        ]
    )
    production_plan = pd.DataFrame(
        [
            {
                "plan_line_id": "PL-0001",
                "plan_version": "2026-11 final",
                "plan_status": "final",
                "build_date": build_date,
                "so_id": "SO-1",
                "fg_code": "FG-1",
                "planned_qty": int(planned_qty),
            }
        ]
    )
    inventory_snapshots = pd.DataFrame(
        [
            {
                "snapshot_date": "2026-10-26",
                "rm_code": "RM-A",
                "so_id": "SO-1",
                "qty_usable": int(stock.get("RM-A", 0)),
            },
            {
                "snapshot_date": "2026-10-26",
                "rm_code": "RM-B",
                "so_id": "SO-1",
                "qty_usable": int(stock.get("RM-B", 0)),
            },
        ]
    )

    hist_pos: list[dict] = []
    hist_pols: list[dict] = []
    hist_recs: list[dict] = []
    if include_history:
        base_dt = pd.Timestamp("2026-08-01")
        for i in range(20):
            po_id = f"PO-H{i + 1:02d}"
            pol_id = f"{po_id}-1"
            grn_id = f"GRN-H{i + 1:02d}"
            created = base_dt + pd.Timedelta(days=i * 2)
            approved = created + pd.Timedelta(days=1)
            lead = 10 + (i % 11)
            grn = approved + pd.Timedelta(days=lead)
            hist_pos.append(
                {
                    "po_id": po_id,
                    "vendor_id": "V01",
                    "buyer_id": "P08",
                    "so_id": "SO-HIST",
                    "created_at": created.strftime("%Y-%m-%d 09:00"),
                    "approved_at": approved.strftime("%Y-%m-%d 14:00"),
                    "currency": "INR",
                    "status": "approved",
                }
            )
            hist_pols.append(
                {
                    "po_line_id": pol_id,
                    "po_id": po_id,
                    "rm_code": "RM-A",
                    "qty": 50,
                    "unit_price": 100.0,
                    "promised_date": (approved + pd.Timedelta(days=3)).strftime("%Y-%m-%d"),
                    "qty_received": 50,
                }
            )
            hist_recs.append(
                {
                    "receipt_id": grn_id,
                    "po_line_id": pol_id,
                    "gate_date": grn.strftime("%Y-%m-%d"),
                    "grn_date": grn.strftime("%Y-%m-%d"),
                    "qty": 50,
                }
            )

    all_pos = hist_pos + list(po_rows or [])
    all_pols = hist_pols + list(po_line_rows or [])
    all_recs = hist_recs + list(receipt_rows or [])
    all_qcs = list(qc_rows or [])
    all_acts = list(actual_rows or [])

    purchase_orders = (
        pd.DataFrame(all_pos)
        if all_pos
        else pd.DataFrame(
            {
                "po_id": pd.Series(dtype="str"),
                "vendor_id": pd.Series(dtype="str"),
                "buyer_id": pd.Series(dtype="str"),
                "so_id": pd.Series(dtype="str"),
                "created_at": pd.Series(dtype="str"),
                "approved_at": pd.Series(dtype="str"),
                "currency": pd.Series(dtype="str"),
                "status": pd.Series(dtype="str"),
            }
        )
    )
    purchase_order_lines = (
        pd.DataFrame(all_pols)
        if all_pols
        else pd.DataFrame(
            {
                "po_line_id": pd.Series(dtype="str"),
                "po_id": pd.Series(dtype="str"),
                "rm_code": pd.Series(dtype="str"),
                "qty": pd.Series(dtype="int64"),
                "unit_price": pd.Series(dtype="float64"),
                "promised_date": pd.Series(dtype="str"),
                "qty_received": pd.Series(dtype="int64"),
            }
        )
    )
    receipts = (
        pd.DataFrame(all_recs)
        if all_recs
        else pd.DataFrame(
            {
                "receipt_id": pd.Series(dtype="str"),
                "po_line_id": pd.Series(dtype="str"),
                "gate_date": pd.Series(dtype="str"),
                "grn_date": pd.Series(dtype="str"),
                "qty": pd.Series(dtype="int64"),
            }
        )
    )
    quality_checks = (
        pd.DataFrame(all_qcs)
        if all_qcs
        else pd.DataFrame(
            {
                "receipt_id": pd.Series(dtype="str"),
                "checked_at": pd.Series(dtype="str"),
                "qty_passed": pd.Series(dtype="int64"),
                "qty_rejected": pd.Series(dtype="int64"),
                "checked_by": pd.Series(dtype="str"),
            }
        )
    )
    production_actuals = (
        pd.DataFrame(all_acts)
        if all_acts
        else pd.DataFrame(
            {
                "build_date": pd.Series(dtype="str"),
                "so_id": pd.Series(dtype="str"),
                "fg_code": pd.Series(dtype="str"),
                "built_qty": pd.Series(dtype="int64"),
            }
        )
    )

    raw = {
        "customers": customers,
        "vendors": vendors,
        "people": people,
        "products": products,
        "bom": bom,
        "sales_orders": sales_orders,
        "sales_order_lines": sales_order_lines,
        "production_plan": production_plan,
        "inventory_snapshots": inventory_snapshots,
        "purchase_orders": purchase_orders,
        "purchase_order_lines": purchase_order_lines,
        "receipts": receipts,
        "quality_checks": quality_checks,
        "production_actuals": production_actuals,
    }
    return type_tables(raw)
