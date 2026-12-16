import numpy as np
import pandas as pd

ROLLUP_METRICS = [
    "planned_qty",
    "built_qty",
    "expected_qty",
    "planned_value",
    "built_value",
    "likely_to_build_value",
    "expected_value",
    "value_at_risk",
    "readiness",
]


def rollup(df: pd.DataFrame, level: str) -> pd.DataFrame:
    work = df.assign(
        planned_value=df["planned_qty"] * df["price"],
        built_value=df["built_qty"] * df["price"],
        expected_value=df["expected_qty"] * df["price"],
    )
    sum_cols = [
        "planned_qty",
        "built_qty",
        "expected_qty",
        "planned_value",
        "built_value",
        "expected_value",
    ]

    if level == "month":
        totals = {c: work[c].sum() for c in sum_cols}
        out = pd.DataFrame([totals])
        keys: list[str] = []
    elif level == "day":
        keys = ["build_date"]
        out = work.groupby(keys, as_index=False)[sum_cols].sum().sort_values(keys).reset_index(drop=True)
    elif level == "order":
        keys = ["so_id"]
        out = work.groupby(keys, as_index=False)[sum_cols].sum().sort_values(keys).reset_index(drop=True)
    elif level == "product":
        keys = ["so_id", "fg_code"]
        out = work.groupby(keys, as_index=False)[sum_cols].sum().sort_values(keys).reset_index(drop=True)
    else:
        raise ValueError(f"Unsupported rollup level: {level}")

    out["likely_to_build_value"] = out["expected_value"] - out["built_value"]
    out["value_at_risk"] = out["planned_value"] - out["expected_value"]
    out["readiness"] = np.where(
        out["planned_value"] > 0,
        out["expected_value"] / out["planned_value"],
        0.0,
    )
    return out[keys + ROLLUP_METRICS]
