from __future__ import annotations

import logging
import threading
import time

from fastapi.testclient import TestClient

import app.main as app_main


def test_warmup_nonblocking_and_byte_identical(d, monkeypatch, caplog):
    app_main._DATA = d
    app_main._clear_all_caches()

    monkeypatch.setattr(app_main, "_warm_default_views", lambda *_args: None)
    with TestClient(app_main.app) as c_cold:
        cold_month = c_cold.get("/api/month?as_of=2026-12-15&month=2026-12").content
        cold_months = c_cold.get("/api/months?as_of=2026-12-15").content
        cold_cutoffs = c_cold.get("/api/backtest/cutoffs").content
        cold_bt_nov = c_cold.get("/api/backtest?as_of=2026-11-01&month=2026-11").content
        cold_bt_dec = c_cold.get(
            "/api/backtest?as_of=2026-12-01&month=2026-12&plan_until=2026-12-14&horizon_end=2026-12-14"
        ).content
    monkeypatch.undo()
    app_main._clear_all_caches()

    started = threading.Event()
    release = threading.Event()

    def slow_warm(stop_event: threading.Event | None = None) -> None:
        started.set()
        release.wait(timeout=5.0)

    monkeypatch.setattr(app_main, "_warm_default_views", slow_warm)
    t0 = time.perf_counter()
    with TestClient(app_main.app) as c_nonblock:
        assert started.wait(timeout=1.0)
        r_health = c_nonblock.get("/api/health")
        elapsed = time.perf_counter() - t0
        assert r_health.status_code == 200
        assert elapsed < 1.5
        release.set()

    monkeypatch.undo()
    app_main._clear_all_caches()
    app_main._warm_default_views(threading.Event())

    with TestClient(app_main.app) as c_warm:
        assert c_warm.get("/api/month?as_of=2026-12-15&month=2026-12").content == cold_month
        assert c_warm.get("/api/months?as_of=2026-12-15").content == cold_months
        assert c_warm.get("/api/backtest/cutoffs").content == cold_cutoffs
        assert c_warm.get("/api/backtest?as_of=2026-11-01&month=2026-11").content == cold_bt_nov
        assert (
            c_warm.get(
                "/api/backtest?as_of=2026-12-01&month=2026-12&plan_until=2026-12-14&horizon_end=2026-12-14"
            ).content
            == cold_bt_dec
        )

    def boom():
        raise RuntimeError("simulated warm-up error")

    monkeypatch.setattr(app_main, "_cached_month_payload", lambda *args: boom())
    with caplog.at_level(logging.ERROR, logger="uvicorn.error"):
        app_main._warm_default_views(threading.Event())
    assert "Background cache warm-up failed" in caplog.text
