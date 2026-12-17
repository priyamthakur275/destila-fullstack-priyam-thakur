from __future__ import annotations

from collections import defaultdict
from typing import TYPE_CHECKING

import pandas as pd

if TYPE_CHECKING:
    from app.engine.score import Engine


def chase_list(engine: Engine, df: pd.DataFrame) -> pd.DataFrame:
    """Rupees gained per event if that event were made certain, other events unchanged."""
    gain = defaultdict(float)
    for r in df.itertuples():
        for units, evs, _p, _ in r.segments:
            if not evs:
                continue
            for ev, pe in evs.items():
                others = 1.0
                for e2, p2 in evs.items():
                    if e2 != ev:
                        others *= p2
                gain[ev] += units * r.price * (1 - pe) * others
    rows = []
    for ev, g in gain.items():
        if g <= 0:
            continue
        m = dict(engine.event_meta[ev])
        m["parts"] = sorted(m["parts"])
        m["value_gain"] = g
        rows.append(m)
    if not rows:
        return pd.DataFrame(
            columns=["event", "kind", "po_id", "vendor_id", "buyer_id", "so_id", "parts", "value_gain"]
        )
    return pd.DataFrame(rows).sort_values("value_gain", ascending=False).reset_index(drop=True)
