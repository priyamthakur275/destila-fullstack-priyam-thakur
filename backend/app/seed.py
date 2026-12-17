import os
from pathlib import Path
import sys

import pandas as pd
from sqlalchemy.engine import Engine as SAEngine

from app.db import get_engine
from app.engine.loader import BONUS_STEMS, TABLE_STEMS

MISSING_DATA_MSG = "data/ not found. Put the pack's data folder at ./data (see README)"


def seed_database(
    data_dir: str | Path | None = None,
    sa_engine: SAEngine | None = None,
) -> dict[str, int]:
    root = Path(data_dir or os.environ.get("DATA_DIR", "../data"))
    tables_dir = root / "tables"
    bonus_dir = root / "bonus"

    if not root.is_dir() or not tables_dir.is_dir():
        print(MISSING_DATA_MSG, file=sys.stderr)
        sys.exit(1)

    csv_paths: list[tuple[str, Path]] = []
    for stem in TABLE_STEMS:
        p = tables_dir / f"{stem}.csv"
        if not p.is_file():
            print(f"{MISSING_DATA_MSG} (missing tables/{stem}.csv)", file=sys.stderr)
            sys.exit(1)
        csv_paths.append((stem, p))

    for stem in BONUS_STEMS:
        p = bonus_dir / f"{stem}.csv"
        if not p.is_file():
            print(f"{MISSING_DATA_MSG} (missing bonus/{stem}.csv)", file=sys.stderr)
            sys.exit(1)
        csv_paths.append((stem, p))

    engine = sa_engine or get_engine()
    counts: dict[str, int] = {}
    for stem, path in csv_paths:
        df = pd.read_csv(path)
        table_name = f"raw_{stem}"
        df.to_sql(table_name, engine, if_exists="replace", index=False)
        counts[table_name] = len(df)
        print(f"{table_name}: {len(df)} rows")

    return counts


if __name__ == "__main__":
    seed_database()
