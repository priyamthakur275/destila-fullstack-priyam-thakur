import { describe, expect, it } from "vitest";
import { buildChaseCsv, buildCsv, buildInboxCsv, csvCell } from "./csv";
import type { ChaseRow, InboxRow } from "./types";

describe("csv helpers", () => {
  it("prepends UTF-8 BOM and formats numbers without rupee symbol or commas", () => {
    const out = buildCsv(["Name", "Amount"], [["Order, 1", 1234567.89]]);
    expect(out.startsWith("\uFEFF")).toBe(true);
    const lines = out.slice(1).split("\r\n");
    expect(lines[0]).toBe("Name,Amount");
    expect(lines[1]).toBe('"Order, 1",1234567.89');
  });

  it("quotes commas, quotes, and newlines properly", () => {
    expect(csvCell('He said "hi"')).toBe('"He said ""hi"""');
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(csvCell("a,b")).toBe('"a,b"');
  });

  it("guards formula-injection prefixes on text cells while keeping negative numbers unquoted", () => {
    expect(csvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(csvCell("+1234")).toBe("'+1234");
    expect(csvCell("-cmd")).toBe("'-cmd");
    expect(csvCell("@evil")).toBe("'@evil");
    expect(csvCell("=1+1,2")).toBe('"\'=1+1,2"');
    expect(csvCell(-42)).toBe("-42");
  });

  it("builds chase and inbox CSVs with plain numeric money columns", () => {
    const chaseRow: ChaseRow = {
      rank: 1,
      event: "PO-4785",
      kind: "po",
      po_approved: false,
      action: "Approve PO-4785",
      owner: { person_id: "P07", name: "Manish Gupta", role: "Purchase head" },
      value_gain: 11535512.25,
      needed_by: "2026-12-15",
      orders_affected: [{ so_id: "SO-168", fg_code: "CH-90-BB" }],
      po_id: "PO-4785",
      vendor: { id: "V26", name: "Pearl River, Ltd" },
      parts: [{ code: "RM-MTR", name: "BLDC motor" }],
    };
    const chaseOut = buildChaseCsv([chaseRow]);
    expect(chaseOut.startsWith("\uFEFF")).toBe(true);
    expect(chaseOut).toContain(",11535512.25,");
    expect(chaseOut).toContain('"Pearl River, Ltd"');
    expect(chaseOut).not.toContain("₹");

    const inboxRow: InboxRow = {
      row_id: 1,
      customer: "Homeline Retail",
      so_id: "SO-147",
      so_due_date: "2026-12-18",
      so_value: 15698272,
      fg_code: "HB-4B-GB",
      fg_name: "Hob 4 burner",
      build_date: "2026-12-15",
      planned_qty: 100,
      value_at_risk: 1183477,
      rm_code: "RM-IGN-0001",
      rm_name: "Auto ignition",
      qty_needed: 100,
      qty_usable: 0,
      stage: "PO raised (with supplier)",
      stage_order: 4,
      owner: "Rohan Mehta",
      days_in_stage: 5,
      root_cause: "=Supplier delay",
      severity: "Critical",
      vendor: "Vishwas Electronics",
      po_id: "PO-5427",
      var_counted: true,
      ledger_usable: 0,
      usable_mismatch: false,
      value_at_risk_missing: false,
    };
    const inboxOut = buildInboxCsv([inboxRow]);
    expect(inboxOut).toContain("'=Supplier delay");
    expect(inboxOut).toContain(",1183477,true");
    expect(inboxOut).not.toContain("₹");
  });
});
