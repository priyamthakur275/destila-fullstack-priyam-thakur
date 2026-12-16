from contextlib import asynccontextmanager
from datetime import date
from functools import lru_cache
import re

from fastapi import FastAPI, HTTPException, Query
import pandas as pd

from app.db import get_engine
from app.engine import Engine, load_db, rollup

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
MONTH_RE = re.compile(r"^\d{4}-\d{2}$")

_DATA: dict[str, pd.DataFrame] = {}


def _validate_as_of(as_of: str) -> str:
    if not DATE_RE.match(as_of):
        raise HTTPException(status_code=400, detail=f"Invalid as_of date '{as_of}'; expected YYYY-MM-DD")
    try:
        date.fromisoformat(as_of)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid calendar date '{as_of}'") from exc
    return as_of


def _validate_month(month: str) -> str:
    if not MONTH_RE.match(month):
        raise HTTPException(status_code=400, detail=f"Invalid month '{month}'; expected YYYY-MM")
    mm = int(month[5:7])
    if mm < 1 or mm > 12:
        raise HTTPException(status_code=400, detail=f"Invalid month '{month}'; expected YYYY-MM")
    return month


@lru_cache(maxsize=32)
def _cached_score(as_of: str, month: str) -> dict:
    min_snap = _DATA["inventory_snapshots"]["snapshot_date"].min()
    if pd.Timestamp(as_of) < min_snap:
        raise ValueError(
            f"as_of date {as_of} precedes earliest inventory snapshot ({min_snap.strftime('%Y-%m-%d')})"
        )
    eng = Engine(_DATA, as_of)
    df, excluded = eng.score_month(month)
    m_row = rollup(df, "month").iloc[0]
    return {
        "as_of": as_of,
        "month": month,
        "plan_version": str(eng.plan_version),
        "plan_status": str(eng.plan_status),
        "snapshot_used": eng.snapshot_used.strftime("%Y-%m-%d"),
        "planned_value": float(m_row["planned_value"]),
        "expected_value": float(m_row["expected_value"]),
        "value_at_risk": float(m_row["value_at_risk"]),
        "readiness": float(m_row["readiness"]),
        "planned_qty": int(m_row["planned_qty"]),
        "expected_qty": float(m_row["expected_qty"]),
        "built_qty": int(m_row["built_qty"]),
        "excluded_cancelled_lines": int(len(excluded)),
    }


@asynccontextmanager
async def lifespan(app: FastAPI):
    global _DATA
    _DATA = load_db(get_engine())
    _cached_score.cache_clear()
    yield
    _cached_score.cache_clear()


app = FastAPI(title="Destila Plan Readiness API", lifespan=lifespan)


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "tables": {name: int(len(df)) for name, df in sorted(_DATA.items())},
    }


@app.get("/api/score")
def get_score(
    as_of: str = Query(default="2026-12-15"),
    month: str = Query(default="2026-12"),
):
    as_of = _validate_as_of(as_of)
    month = _validate_month(month)
    try:
        return _cached_score(as_of, month)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
