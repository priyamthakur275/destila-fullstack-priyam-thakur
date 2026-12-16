# Destila Plan Readiness Engine

Plan Readiness Score service and analytical engine for monthly production planning, supplier delivery risk, stock ledger reconstruction, chase prioritization, and historical back-testing.

## Data Setup

The dataset is excluded from version control. Copy the dataset folders into `./data` before starting the stack:

```text
data/
├── tables/   # 14 CSV tables (bom.csv, customers.csv, inventory_snapshots.csv, ...)
└── bonus/    # value_chain_inbox.csv
```

## Running with Docker

Optionally copy `.env.example` to `.env` (defaults work out of the box), then start Postgres and the API server:

```bash
docker compose up -d --build
```

On startup, the `api` container seeds all 15 CSVs into Postgres (`raw_<stem>` tables) and starts FastAPI on port `8000`.

### Endpoints

- `GET http://localhost:8000/api/health` — Database health and loaded table row counts.
- `GET http://localhost:8000/api/score?as_of=2026-12-15&month=2026-12` — Monthly plan readiness summary, expected value, value at risk, and plan version/status (`final` or `draft`).

## Running Tests

Inside the running container (includes database parity check):

```bash
docker compose exec api pytest -q
```
