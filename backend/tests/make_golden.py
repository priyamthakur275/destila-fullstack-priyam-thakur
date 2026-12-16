import importlib.util
import os
from pathlib import Path

LINE_COLS = [
    "plan_line_id",
    "build_date",
    "so_id",
    "fg_code",
    "planned_qty",
    "built_qty",
    "price",
    "price_missing",
    "expected_qty",
]

CHASE_COLS = [
    "event",
    "kind",
    "po_id",
    "vendor_id",
    "buyer_id",
    "so_id",
    "parts",
    "value_gain",
]


def _load_ref_module():
    here = Path(__file__).resolve()
    candidates = [
        here.parents[2] / "tools" / "engine_ref.py",
        here.parents[1] / "tools" / "engine_ref.py",
    ]
    for path in candidates:
        if path.is_file():
            spec = importlib.util.spec_from_file_location("engine_ref", path)
            mod = importlib.util.module_from_spec(spec)
            assert spec.loader is not None
            spec.loader.exec_module(mod)
            return mod
    raise FileNotFoundError("Could not find tools/engine_ref.py")


def generate_golden(data_dir: str | None = None) -> None:
    ref = _load_ref_module()
    here = Path(__file__).resolve().parent
    default_data = str(here.parents[1] / "data")
    root = data_dir or os.environ.get("DATA_DIR", default_data)
    d = ref.load(root)

    out_dir = here / "golden"
    out_dir.mkdir(parents=True, exist_ok=True)

    e_nov1 = ref.Engine(d, "2026-11-01")
    df_nov1, _ = e_nov1.score_month("2026-11")
    df_nov1[LINE_COLS].to_csv(out_dir / "lines_nov1.csv", index=False, float_format="%.10f")

    e_dec15 = ref.Engine(d, "2026-12-15")
    df_dec15, _ = e_dec15.score_month("2026-12")
    df_dec15[LINE_COLS].to_csv(out_dir / "lines_dec15.csv", index=False, float_format="%.10f")

    ch_dec15 = ref.chase_list(e_dec15, df_dec15).copy()
    ch_dec15["parts"] = ch_dec15["parts"].map(lambda xs: "|".join(xs))
    ch_dec15[CHASE_COLS].to_csv(out_dir / "chase_dec15.csv", index=False, float_format="%.10f")

    e_jan = ref.Engine(d, "2026-12-15")
    df_jan, _ = e_jan.score_month("2027-01")
    df_jan[LINE_COLS].to_csv(out_dir / "lines_jan_draft.csv", index=False, float_format="%.10f")


if __name__ == "__main__":
    generate_golden()
