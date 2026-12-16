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
docker compose exec api pytest -q
cd frontend && npx vitest run
cd frontend && npx playwright test
```

## Folder map

- `backend/app/engine` — Stock ledger reconstruction, arrival-rate models, monthly scoring, rollups, chase ranking, explanations, and back-testing.
- `backend/tests` — Golden parity, no-look-ahead, ledger, back-test, what-if, API, and database tests.
- `frontend/src` — React + TypeScript web interface, Indian currency/date formatters, and screen tests.
- `tools/engine_ref.py` — Reference engine implementation used to generate golden test outputs.

data/ is not in this repo and must never be published.
