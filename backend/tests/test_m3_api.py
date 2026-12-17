import pytest


def test_shortfall_whole_pieces(client):
    r = client.get("/api/orders/SO-144/products/HB-4B-GB?as_of=2026-11-01&month=2026-11")
    assert r.status_code == 200
    parts = {p["rm_code"]: p for p in r.json()["parts"]}
    bur = parts["RM-BUR-L"]
    assert bur["status"] == "No PO for 161 pcs"
    assert bur["shortfall_units"] == 161
    assert bur["shortfall_exact"] == pytest.approx(160.119, abs=0.01)


def test_needed_now_wording(client):
    top = client.get("/api/chase?limit=1").json()["rows"][0]
    assert top["action"] == "Approve PO-4785 (BLDC motor 1350 m3/h) \u2014 needed now"


def test_check_order_owner_is_planning_head(client):
    rows = client.get("/api/chase?limit=500").json()["rows"]
    so128 = [r for r in rows if r["kind"] == "no_po" and r["event"].startswith("nopo:SO-128:")]
    assert so128
    assert so128[0]["action"].startswith("Check order SO-128")
    assert so128[0]["owner"] == {"person_id": "P05", "name": "Sameer Khanna", "role": "Planning head"}


def test_inbox_bottleneck_owner_split(client):
    s = client.get("/api/inbox").json()["summary"]
    total = sum(o["bottleneck_value_at_risk"] for o in s["by_owner"])
    assert total == pytest.approx(347_967_769.0, abs=0.01)
    top = s["by_owner"][0]
    assert top["owner"] == "Manish Gupta"
    assert top["bottleneck_value_at_risk"] == pytest.approx(153_616_053.0, abs=0.01)
    assert "touched_value_at_risk" in top
    assert s["by_owner_note"] == (
        "Each product's value is counted once, under the person holding its furthest-behind part."
    )


def test_meta_endpoint(client):
    m = client.get("/api/meta").json()
    assert [x["month"] for x in m["months"]] == ["2026-10", "2026-11", "2026-12", "2027-01"]
    assert m["months"][-1]["plan_status"] == "draft"
    opts = m["as_of_options"]
    assert opts == sorted(set(opts))
    for d in ("2026-11-01", "2026-12-01", "2026-12-15", "2026-10-05"):
        assert d in opts
    assert m["default_as_of"] == "2026-12-15"
    assert m["default_month"] == "2026-12"
    assert len(m["people"]) == 18


def test_orders_list_sums_to_month(client):
    month = client.get("/api/month").json()
    orders = client.get("/api/orders").json()["orders"]
    assert sum(o["expected_value"] for o in orders) == pytest.approx(month["expected_value"], abs=0.01)
    assert all(
        o["worst_day_flag"] in {"Built", "On track", "At risk", "Behind plan", "Unlikely on the day"}
        for o in orders
    )
    vals = [o["value_at_risk"] for o in orders]
    assert vals == sorted(vals, reverse=True)
    one_line_behind = [o for o in orders if o["total_lines"] == 1 and o["behind_lines"] == 1]
    assert one_line_behind
    assert one_line_behind[0]["day_status_summary"] == "1 of 1 line behind plan"


def test_day_flag_behind_plan_vs_unlikely(client):
    dec3 = client.get("/api/days/2026-12-03?as_of=2026-12-15&month=2026-12")
    assert dec3.status_code == 200
    dec3_lines = [line for o in dec3.json()["orders"] for line in o["lines"] if line["built_qty"] < line["planned_qty"]]
    assert len(dec3_lines) > 0
    assert all(line["day_flag"] == "Behind plan" for line in dec3_lines)

    dec21 = client.get("/api/days/2026-12-21?as_of=2026-12-15&month=2026-12")
    assert dec21.status_code == 200
    dec21_lines = [line for o in dec21.json()["orders"] for line in o["lines"]]
    assert any(line["day_flag"] == "Unlikely on the day" for line in dec21_lines)


def test_action_text_formatted_dates(client):
    rows = client.get("/api/chase?limit=50").json()["rows"]
    so172 = [r for r in rows if r["event"] == "nopo:SO-172:RM-MTB-75"][0]
    assert so172["action"] == "Raise PO for Motor mounting bracket 75 on SO-172 by Sat 19 Dec"
    po4827 = [r for r in rows if r["event"] == "PO-4827"][0]
    assert po4827["action"].endswith("needed by Mon 21 Dec")


def test_month_tiles_add_up(client):
    m = client.get("/api/month").json()
    assert m["built_value"] + m["likely_to_build_value"] == pytest.approx(m["expected_value"], abs=0.01)
    assert m["built_value"] >= 0
