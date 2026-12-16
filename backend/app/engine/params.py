PARAMS = dict(
    qc_lag_days=2,
    ready_buffer_days=1,
    age_bands=(0, 15, 30, 60),
    vendor_shrink_k=10.0,
    use_vendor_factor=True,
    use_yield=True,
    backlog_first=False,
    horizon='month_end',
    late_cover_rate=0.25,
    horizon_end=None,
    plan_until=None,
    horizon_days=400,
)
