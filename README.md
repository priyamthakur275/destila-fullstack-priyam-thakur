# Plan Readiness Score

Plan Readiness Score answers one operational question every morning: "can we build what we planned?" It scores monthly production plans from stores, incoming quality checks, and supplier delivery history as of any date, and ranks the actions that unlock the most plan value.

## Run it

Place the pack's `data/` folder at the repository root so it contains `./data/tables/` (14 CSV files) and `./data/bonus/value_chain_inbox.csv`.

```bash
cp .env.example .env && docker compose up --build
```

Then open http://localhost:8080. Expected first screen: **December**, as of **Tue 15 Dec**, **43%** likely, **Rs 13.4 Cr** at risk.

## Run tests

```bash
docker compose exec api pytest -q -m "not slow"   # fast suite: 49 passed in ~4m 29s
docker compose exec api pytest -q               # full suite: 55 passed in ~30m 31s
cd frontend && npx vitest run
cd frontend && npx playwright test
```

The six tests marked `slow` are exhaustive invariant sweeps that recompute the scoring engine many times across dates, chase actions, what-if options, and cut-offs.

## Folder map

- `backend/app/engine` — Stock ledger reconstruction, arrival-rate models, monthly scoring, rollups, chase ranking, explanations, and back-testing.
- `backend/tests` — Golden parity, no-look-ahead, ledger, back-test, what-if, API, and database tests.
- `frontend/src` — React + TypeScript web interface, Indian currency/date formatters, and screen tests.
- `tools/engine_ref.py` — Reference engine implementation used to generate golden test outputs.

## Architecture

```mermaid
flowchart LR
  B["Browser (1920x1080 / 1366x768)"] --> N["nginx :8080"]
  N -->|"/api/*"| F["FastAPI :8000"]
  F --> PG["Postgres 16"]
  subgraph API ["FastAPI Engine Modules"]
    direction TB
    L["loader & ledger"] --> R["rates (hazards & yield)"]
    R --> S["score & rollups"]
    S --> C["chase & explain"]
    S --> BT["backtest"]
  end
  F --- API
```

## How to read the score in one page

- **What the score is:** Plan readiness is the share of planned monthly output value expected to be buildable by month-end, where already-built units count in full and remaining units are weighted by material arrival odds.
- **How a line is split into units:** Each planned line walks the ordered supply queue per BOM part and splits into unit slices sharing the same required prefix of deliveries, so partial stores or partial receipts earn proportional credit.
- **One PO is one event:** Parts sharing the same purchase order are tied to one supplier delivery event so delays block dependent parts together instead of multiplying independent probabilities.
- **Why promised dates are ignored:** Historical supplier promised dates consistently understate delivery times, so arrival probabilities use observed lane delivery hazards, shrunk vendor speed factors, and approval-wait hazards strictly before the cutoff date.
- **Month-end deadline:** Monthly readiness checks whether parts arrive and clear quality inspection with buffer before month-end, while individual daily build dates drive the day-level schedule flags.
- **What the chase list and what-if do:** The chase list ranks open blockers by rupees unlocked if fixed individually, and what-if re-runs the full engine with hypothetical delivery dates to show the net readiness change.
- **Back-test accuracy on the Month screen:** The Month screen shows how far the score was off in back-tests, computed from the Back-test screen's cut-off table.

## Design decisions

- **What the score means:** Readiness is the fraction of planned monthly output value expected to be buildable by month-end (100% credit for units already built, full credit for units covered by stores, hazard-weighted probability for units waiting on supply, and fitted partial credit when no PO exists yet).
- **One event per PO:** Parts arriving on the same purchase order share one supplier/truck event so a delayed PO blocks all dependent parts together rather than multiplying independent probabilities for the same delivery.
- **Promised dates ignored:** Supplier promised dates in the data run 10–16 days early (median), so arrival probabilities are driven by empirical lane hazards, shrunk vendor speed factors, and approval-wait hazards observed strictly before the cutoff date.
- **Per-unit credit:** Each planned line is split into unit segments across the BOM prefix instead of all-or-nothing scoring, so partial stores or partial receipts give proportional readiness credit and allow smooth chase-gain attribution.
- **Month-end deadline:** Monthly readiness checks whether parts arrive and pass quality inspection (`qc_lag_days = 2`) at least `ready_buffer_days = 1` day before month-end, while individual daily build dates drive the separate day-status flag (`On track`, `At risk`, `Unlikely on the day`, `Behind plan`).
- **Stock ledger start-of-day:** Because historical snapshots only exist weekly and omit 3 tracked parts, start-of-day usable stock is rebuilt from the latest snapshot on or before `as_of` plus prior passed IQC receipts minus prior BOM-exploded production actuals (and from full QC-minus-consumption for snapshot-missing parts).

## Known limits

- No factory line-capacity or shift-scheduling model; a day is treated as buildable if materials are available.
- Lots on different purchase orders are treated as statistically independent.
- Back-testing covers one full closed month (November, plus the 1–14 December mid-month check) with one fitted late-cover parameter (`0.25`, fitted on October only as of 1 November and October+November as of 15 December).
- Product-level calibration error (MAE) is about 27 percentage points on November (`0.269`).
- Local demo only (no login or user accounts); runs on `http://localhost:8080`, first start takes about 7 seconds until `/api/health` is ready and about 30 seconds for background cache warm-up, and the `data/` folder must be supplied separately and is never committed.

data/ is not in this repo and must never be published.
