import pytest


def test_inbox_deduplicated_value_at_risk(d):
    if "value_chain_inbox" not in d:
        pytest.skip("value_chain_inbox not loaded")
    inbox = d["value_chain_inbox"]
    dedup_var = inbox.drop_duplicates(["so_id", "fg_code", "build_date"])["value_at_risk"].sum()
    assert float(dedup_var) == pytest.approx(347_967_769.0, abs=0.01)
