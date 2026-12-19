import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "./App";

vi.mock("recharts", async () => {
  const actual = await vi.importActual<typeof import("recharts")>("recharts");
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children?: ReactNode }) => (
      <div style={{ width: 800, height: 300 }}>
        {isValidElement(children)
          ? cloneElement(children as ReactElement<{ width?: number; height?: number }>, {
              width: 800,
              height: 300,
            })
          : children}
      </div>
    ),
  };
});

const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true };

const FORBIDDEN_PATTERN = /\b(event|segment|hazard|horizon|expected_qty|late cover)\b/i;

const CTX = {
  as_of: "2026-12-15",
  month: "2026-12",
  plan_version: "2026-12 final",
  plan_status: "final",
  snapshot_used: "2026-12-15",
  late_cover_rate: 0.25,
  fitted_on: ["2026-10", "2026-11"],
};

const CHASE_ROW = {
  rank: 1,
  event: "PO-4785",
  kind: "po",
  po_approved: false,
  action: "Approve PO-4785 (BLDC motor 1350 m3/h) — needed now",
  owner: { person_id: "P07", name: "Manish Gupta", role: "Purchase head" },
  value_gain: 11_535_512.25,
  needed_by: "2026-12-15",
  orders_affected: [{ so_id: "SO-168", fg_code: "CH-90-BS" }],
  po_id: "PO-4785",
  vendor: { id: "V26", name: "Pearl River Motor Works" },
  parts: [{ code: "RM-MTR-BLDC", name: "BLDC motor 1350 m3/h" }],
};

function mockPayload(url: string): unknown {
  if (url.startsWith("/api/meta")) {
    return {
      months: [
        { month: "2026-11", version: "2026-11 final", status: "final", plan_version: "2026-11 final", plan_status: "final" },
        { month: "2026-12", version: "2026-12 final", status: "final", plan_version: "2026-12 final", plan_status: "final" },
        { month: "2027-01", version: "2027-01 draft v1", status: "draft", plan_version: "2027-01 draft v1", plan_status: "draft" },
      ],
      as_of_options: ["2026-11-01", "2026-12-15"],
      default_as_of: "2026-12-15",
      default_month: "2026-12",
      people: [{ id: "P07", person_id: "P07", name: "Manish Gupta", role: "Purchase head" }],
    };
  }
  if (url.startsWith("/api/month")) {
    return {
      context: CTX,
      planned_qty: 25150,
      built_qty: 3920,
      expected_qty: 10615,
      planned_value: 234_930_320.5,
      built_value: 32_391_098.7,
      likely_to_build_value: 68_081_600.0,
      expected_value: 100_472_698.7,
      value_at_risk: 134_457_621.8,
      readiness: 0.4277,
      excluded_cancelled_lines: [],
      days: [
        {
          build_date: "2026-12-15",
          planned_qty: 1000,
          built_qty: 200,
          expected_qty: 500,
          planned_value: 10_000_000,
          built_value: 2_000_000,
          likely_to_build_value: 3_000_000,
          expected_value: 5_000_000,
          value_at_risk: 5_000_000,
          readiness: 0.5,
        },
      ],
      lost_by_reason: { "Waiting on supply": 81_956_337.7, "No PO yet": 52_501_284.1, "BOM not approved": 0 },
      top_actions: [CHASE_ROW],
    };
  }
  if (url.startsWith("/api/days/")) {
    return {
      context: CTX,
      date: "2026-12-15",
      planned_qty: 100,
      built_qty: 0,
      expected_qty: 80,
      planned_value: 1_000_000,
      built_value: 0,
      likely_to_build_value: 800_000,
      expected_value: 800_000,
      value_at_risk: 200_000,
      readiness: 0.8,
      orders: [
        {
          so_id: "SO-147",
          customer_id: "C01",
          customer_name: "Homeline Retail",
          due_date: "2026-12-18",
          planned_qty: 100,
          built_qty: 0,
          expected_qty: 80,
          planned_value: 1_000_000,
          built_value: 0,
          likely_to_build_value: 800_000,
          expected_value: 800_000,
          value_at_risk: 200_000,
          readiness: 0.8,
          lines: [
            {
              plan_line_id: "PL-1",
              fg_code: "HB-4B-GB",
              fg_name: "Hob 4 burner glass black",
              planned: 100,
              built: 0,
              expected: 80,
              planned_qty: 100,
              built_qty: 0,
              expected_qty: 80,
              price: 10_000,
              price_missing: false,
              planned_value: 1_000_000,
              expected_value: 800_000,
              value_at_risk: 200_000,
              readiness: 0.8,
              day_flag: "On track",
            },
          ],
        },
      ],
    };
  }
  if (url.startsWith("/api/orders/SO-147/products/HB-4B-GB")) {
    return {
      context: CTX,
      so_id: "SO-147",
      customer_id: "C01",
      customer_name: "Homeline Retail",
      fg_code: "HB-4B-GB",
      fg_name: "Hob 4 burner glass black",
      bom_status: "approved",
      price: 10_000,
      price_missing: false,
      planned_qty: 100,
      built_qty: 0,
      expected_qty: 85,
      planned_value: 1_000_000,
      built_value: 0,
      likely_to_build_value: 850_000,
      expected_value: 850_000,
      value_at_risk: 150_000,
      readiness: 0.85,
      lines: [
        {
          plan_line_id: "PL-1",
          build_date: "2026-12-15",
          planned_qty: 100,
          built_qty: 0,
          expected_qty: 85,
          planned_value: 1_000_000,
          expected_value: 850_000,
          value_at_risk: 150_000,
          readiness: 0.85,
          day_flag: "On track",
        },
      ],
      parts: [
        {
          rm_code: "RM-BUR-L",
          rm_name: "Brass burner set large",
          qty_per_fg: 4,
          pooled: false,
          need_total: 400,
          free_at_start: 100,
          shortfall_units: 100,
          shortfall_exact: 100,
          status: "No PO for 100 pcs",
          lots: [
            {
              event: "PO-4785",
              kind: "po",
              po_id: "PO-4785",
              po_approved: false,
              ref: "PO-4785-1",
              qty_effective: 200,
              needed: true,
              p: 0.41,
            },
          ],
        },
      ],
      blocking: [CHASE_ROW],
    };
  }
  if (url.startsWith("/api/orders/SO-147")) {
    return {
      context: CTX,
      header: {
        so_id: "SO-147",
        customer_id: "C01",
        customer_name: "Homeline Retail",
        due_date: "2026-12-18",
        created_at: "2026-10-01 10:00",
        status: "confirmed",
        order_value: 1_000_000,
        due_before_created: false,
      },
      planned_qty: 100,
      built_qty: 0,
      expected_qty: 85,
      planned_value: 1_000_000,
      built_value: 0,
      likely_to_build_value: 850_000,
      expected_value: 850_000,
      value_at_risk: 150_000,
      readiness: 0.85,
      products: [
        {
          so_id: "SO-147",
          fg_code: "HB-4B-GB",
          fg_name: "Hob 4 burner glass black",
          price_missing: false,
          day_flags: ["On track"],
          planned_qty: 100,
          built_qty: 0,
          expected_qty: 85,
          planned_value: 1_000_000,
          built_value: 0,
          likely_to_build_value: 850_000,
          expected_value: 850_000,
          value_at_risk: 150_000,
          readiness: 0.85,
        },
      ],
    };
  }
  if (url.startsWith("/api/orders")) {
    return {
      context: CTX,
      orders: [
        {
          so_id: "SO-147",
          customer_name: "Homeline Retail",
          due_date: "2026-12-18",
          planned_qty: 100,
          built_qty: 0,
          expected_qty: 85,
          planned_value: 1_000_000,
          built_value: 0,
          likely_to_build_value: 850_000,
          expected_value: 850_000,
          value_at_risk: 150_000,
          readiness: 0.85,
          products: 1,
          worst_day_flag: "On track",
          total_lines: 1,
          behind_lines: 0,
          unlikely_lines: 0,
          at_risk_lines: 0,
          day_status_summary: "On track",
        },
      ],
    };
  }
  if (url.startsWith("/api/pos/")) {
    return {
      context: CTX,
      header: {
        po_id: "PO-4785",
        so_id: "SO-168",
        currency: "USD",
        vendor: {
          vendor_id: "V26",
          name: "Pearl River Motor Works",
          lane: "Import",
          country: "China",
          median_promised_lead_days: 3,
          median_actual_lead_days: 21,
        },
        buyer_id: "P09",
        buyer_name: "Kavya Nair",
        created_at: "2026-10-03 10:00",
        approved: false,
        approved_at: "not approved",
        age_days: 73,
      },
      lines: [
        {
          po_line_id: "PO-4785-1",
          rm_code: "RM-MTR-BLDC",
          rm_name: "BLDC motor 1350 m3/h",
          qty: 1200,
          unit_price: 1800,
          received: 0,
          promised_date: "2026-10-06",
          promised_label: "promised",
          p_arrive_by_month_end: 0.41,
        },
      ],
      receipts: [],
      depends: [
        {
          so_id: "SO-168",
          fg_code: "CH-90-BS",
          fg_name: "Chimney 90cm BLDC Silver",
          units_at_stake: 1000,
          value_at_stake: 11_535_512.25,
        },
      ],
    };
  }
  if (url.startsWith("/api/vendors/")) {
    return {
      context: CTX,
      vendor_id: "V26",
      name: "Pearl River Motor Works",
      lane: "Import",
      country: "China",
      po_lines: 40,
      pct_received: 0.8,
      median_actual_lead_days: 21,
      median_promised_lead_days: 3,
      qc_yield: 0.97,
      vendor_factor: 0.9,
      open_pos: [
        { id: "PO-4785", po_id: "PO-4785", so_id: "SO-168", approved: false, age: 73, age_days: 73, p: 0.41 },
      ],
    };
  }
  if (url.startsWith("/api/chase")) {
    return { context: CTX, total: 1, rows: [CHASE_ROW] };
  }
  if (url.startsWith("/api/whatif-options")) {
    return {
      context: CTX,
      supplies: [
        {
          id: "PO-4785",
          kind: "po",
          po_approved: false,
          po_id: "PO-4785",
          so_id: "SO-168",
          vendor_id: "V26",
          vendor_name: "Pearl River Motor Works",
          parts: [{ code: "RM-MTR-BLDC", name: "BLDC motor 1350 m3/h" }],
          value_gain: 11_535_512.25,
        },
      ],
    };
  }
  if (url.startsWith("/api/whatif")) {
    return {
      context: CTX,
      overrides: { "PO-4785": "2026-12-16" },
      before: { readiness: 0.4277, expected_value: 100_472_698.7 },
      after: { readiness: 0.4768, expected_value: 112_008_210.95 },
      value_delta: 11_535_512.25,
      readiness_delta: 0.0491,
      changed_lines: [],
    };
  }
  if (url.startsWith("/api/backtest/cutoffs")) {
    return {
      rows: [
        {
          cutoff: "2026-11-01",
          window: "1-30 Nov",
          pred_count_pct: 52.18,
          built_count_pct: 53.99,
          pred_value_pct: 48.66,
          built_value_pct: 51.28,
          avg_miss_pts: 26.94,
          pairs: 57,
          gap_pts: -1.81,
        },
        {
          cutoff: "2026-12-08",
          window: "8-14 Dec only",
          pred_count_pct: 26.47,
          built_count_pct: 24.0,
          pred_value_pct: 28.5,
          built_value_pct: 25.82,
          avg_miss_pts: 8.92,
          pairs: 21,
          gap_pts: 2.47,
        },
      ],
    };
  }
  if (url.startsWith("/api/backtest")) {
    return {
      context: CTX,
      summary: { pred_qty: 0.5218, act_qty: 0.54, pred_val: 0.4866, act_val: 0.513, mae_pair: 0.1, brier_pair: 0.123 },
      late_cover_rate: 0.25,
      fitted_on: ["2026-10"],
      calibration: [
        { bucket: "0-20%", low: 0, high: 0.2, pairs: 5, planned: 1000, predicted_mean: 0.12, actual_mean: 0.2 },
      ],
      pairs: [
        { so_id: "SO-144", fg_code: "HB-4B-GB", fg_name: "Hob 4 burner glass black", planned: 200, predicted: 169, actual: 160, price: 11000 },
      ],
    };
  }
  if (url.startsWith("/api/data-issues")) {
    return {
      context: CTX,
      issues: [
        {
          id: "D1",
          title: "Inbox value at risk repeated on every part row",
          count: { naive: 1_797_181_034, deduplicated: 347_967_769 },
          examples: ["SO-151/CH-75-AS/2026-12-15"],
          rule: "Count value at risk once per product and build date",
          where_shown: "Value Chain Inbox summary",
        },
        {
          id: "D14",
          title: "PO line received column reflects future state at historical cutoffs",
          count: 0,
          examples: [],
          rule: "Recompute received quantity strictly from receipts before cutoff date",
          where_shown: "PO detail and historical back-test",
        },
        {
          id: "D15",
          title: "Mixed billing currencies across 1,558 purchase order headers",
          count: { INR: 1160, USD: 202, CNY: 196 },
          examples: ["PO-4002"],
          rule: "Display currency for supplier context only; unit prices are already in INR",
          where_shown: "PO detail header",
        },
      ],
    };
  }
  if (url.startsWith("/api/inbox")) {
    return {
      context: CTX,
      rows: [
        {
          row_id: 1,
          customer: "Homeline Retail",
          so_id: "SO-147",
          so_due_date: "2026-12-18",
          so_value: 15_698_272,
          fg_code: "HB-4B-GB",
          fg_name: "Hob 4 burner glass black",
          build_date: "2026-12-15",
          planned_qty: 100,
          value_at_risk: 1_183_477,
          rm_code: "RM-IGN-0001",
          rm_name: "Auto ignition module",
          qty_needed: 100,
          qty_usable: 0,
          stage: "PO raised (with supplier)",
          stage_order: 4,
          owner: "Kavya Nair",
          days_in_stage: 13,
          root_cause: "Supplier late",
          severity: "Critical",
          vendor: "Vishwas Electronics",
          po_id: "PO-5427",
          var_counted: true,
          ledger_usable: 0,
          usable_mismatch: false,
          value_at_risk_missing: false,
        },
      ],
      summary: {
        totals: { rows: 518, distinct_orders: 46, value_at_risk: 347_967_769, usable_mismatch_rows: 28 },
        by_stage: [
          { stage: "PO raised (with supplier)", stage_order: 4, rows: 132, distinct_orders: 35, value_at_risk: 347_967_769 },
        ],
        by_severity: [{ severity: "Critical", rows: 90, distinct_orders: 15 }],
        by_owner: [
          {
            owner: "Manish Gupta",
            rows: 123,
            critical_rows: 17,
            distinct_orders: 24,
            bottleneck_value_at_risk: 153_616_053,
            touched_value_at_risk: 205_431_023,
          },
        ],
        note: "Orders can involve several owners, so owner totals overlap.",
        by_owner_note: "Each product's value is counted once, under the person holding its furthest-behind part.",
        by_customer: [{ customer: "Homeline Retail", rows: 129, distinct_orders: 11, value_at_risk: 69_313_739 }],
      },
      facets: {
        customer: ["Homeline Retail"],
        stage: ["PO raised (with supplier)"],
        owner: ["Kavya Nair"],
        severity: ["Critical"],
        root_cause: ["Supplier late"],
        vendor: ["Vishwas Electronics"],
      },
    };
  }
  return {};
}

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      return new Response(JSON.stringify(mockPayload(url)), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ROUTES: { path: string; readyText: string }[] = [
  { path: "/?month=2026-12&as_of=2026-12-15", readyText: "43%" },
  { path: "/day/2026-12-15?month=2026-12&as_of=2026-12-15", readyText: "Orders planned on this day" },
  { path: "/orders?month=2026-12&as_of=2026-12-15", readyText: "Orders in December" },
  { path: "/orders/SO-147?month=2026-12&as_of=2026-12-15", readyText: "Products in December" },
  { path: "/orders/SO-147/products/HB-4B-GB?month=2026-12&as_of=2026-12-15", readyText: "Parts needed" },
  { path: "/pos/PO-4785?month=2026-12&as_of=2026-12-15", readyText: "Supplier promised (often late)" },
  { path: "/vendors/V26?month=2026-12&as_of=2026-12-15", readyText: "Open purchase orders" },
  { path: "/chase?month=2026-12&as_of=2026-12-15", readyText: "Gains if done (₹)" },
  { path: "/whatif?add=PO-4785&date=2026-12-16&month=2026-12&as_of=2026-12-15", readyText: "Plan value gained" },
  { path: "/backtest?month=2026-12&as_of=2026-12-15", readyText: "How the score got better" },
  { path: "/inbox?month=2026-12&as_of=2026-12-15", readyText: "518 open problems" },
  { path: "/inbox?mode=mylist&month=2026-12&as_of=2026-12-15", readyText: "Call first" },
  { path: "/data?month=2026-12&as_of=2026-12-15", readyText: "Data issues handled" },
];

describe("no internal label leak on any route", () => {
  it.each(ROUTES)("renders $path without leaking internal terms", async ({ path, readyText }) => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter future={ROUTER_FUTURE} initialEntries={[path]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(readyText)).toBeTruthy();
    });

    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(FORBIDDEN_PATTERN);
  });

  it("month page Built + Likely still to build tiles sum to the displayed Likely total", async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter future={ROUTER_FUTURE} initialEntries={["/?month=2026-12&as_of=2026-12-15"]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("43%")).toBeTruthy();
    });

    expect(screen.getByText("₹3.2 Cr")).toBeTruthy();
    expect(screen.getByText("₹6.8 Cr")).toBeTruthy();
    expect(
      screen.getByText((_, el) => el?.tagName === "DIV" && el?.textContent === "Out of ₹10.0 Cr likely total"),
    ).toBeTruthy();
    expect(screen.queryByText(/planned/)).toBeNull();
  });

  it("backtest page renders More cut-off dates table and note", async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter future={ROUTER_FUTURE} initialEntries={["/backtest?month=2026-12&as_of=2026-12-15"]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("More cut-off dates")).toBeTruthy();
      expect(screen.getByText("8-14 Dec only")).toBeTruthy();
    });
    expect(screen.getByText("52.18%")).toBeTruthy();
    expect(screen.getByText("-1.8 pts")).toBeTruthy();
    expect(screen.getByText("+2.5 pts")).toBeTruthy();
    expect(
      screen.getByText(/Same engine, nothing refitted\. The month total stays within about 7 points/),
    ).toBeTruthy();
  });

  it("month page shows back-test accuracy line when cutoffs load and renders nothing on failure", async () => {
    const qcOk = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={qcOk}>
        <MemoryRouter future={ROUTER_FUTURE} initialEntries={["/?month=2027-01&as_of=2026-12-15"]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(
        screen.getByText(
          (_, el) =>
            el?.tagName === "P" &&
            /In 2 back-tests this score was within 2\.5 points of what was really built \(typically 2\.1\)\. Same month, so these are checkpoints, not independent proofs\./.test(
              el.textContent ?? "",
            ),
        ),
      ).toBeTruthy();
    });
    const link = screen.getByRole("link", { name: "back-tests" });
    expect(link.getAttribute("href")).toBe("/backtest?month=2027-01&as_of=2026-12-15");

    cleanup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.startsWith("/api/backtest/cutoffs")) {
          return new Response(JSON.stringify({ detail: "boom" }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify(mockPayload(url)), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    const qcFail = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={qcFail}>
        <MemoryRouter future={ROUTER_FUTURE} initialEntries={["/?month=2026-12&as_of=2026-12-15"]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("43%")).toBeTruthy();
    });
    await waitFor(() => {
      expect(document.querySelector('[aria-hidden="true"].animate-pulse')).toBeNull();
    });
    expect(screen.queryByText(/back-tests this score was within/)).toBeNull();
    expect(screen.queryByText("Could not load data")).toBeNull();
  });

  it("Month top actions render real links (A1) and Skip link targets #main-content (A2)", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter future={ROUTER_FUTURE} initialEntries={["/?month=2026-12&as_of=2026-12-15"]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const skipLink = screen.getByRole("link", { name: "Skip to main content" });
    expect(skipLink.getAttribute("href")).toBe("#main-content");
    expect(document.querySelector("main")?.id).toBe("main-content");

    await waitFor(() => {
      expect(screen.getByText("43%")).toBeTruthy();
    });
    const actionLink = screen.getByRole("link", {
      name: "Approve PO-4785 (BLDC motor 1350 m3/h) — needed now",
    });
    expect(actionLink.getAttribute("href")).toBe("/chase?month=2026-12&as_of=2026-12-15&highlight=PO-4785");
  });

  it("Order page renders one day-status summary chip and nowrap cells (C1)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.startsWith("/api/orders/SO-168")) {
          const base = mockPayload("/api/orders/SO-147") as Record<string, unknown>;
          return new Response(
            JSON.stringify({
              ...base,
              products: [
                {
                  so_id: "SO-168",
                  fg_code: "CH-90-BB",
                  fg_name: "Chimney 90cm BLDC Black",
                  price_missing: false,
                  day_flags: Array(8).fill("Unlikely on the day"),
                  planned_qty: 1000,
                  built_qty: 0,
                  expected_qty: 140,
                  planned_value: 12_800_000,
                  built_value: 0,
                  likely_to_build_value: 1_790_000,
                  expected_value: 1_790_000,
                  value_at_risk: 11_010_000,
                  readiness: 0.14,
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify(mockPayload(url)), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter future={ROUTER_FUTURE} initialEntries={["/orders/SO-168?month=2026-12&as_of=2026-12-15"]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("8 of 8 lines unlikely")).toBeTruthy();
    });
    expect(screen.queryAllByText("Unlikely on the day")).toHaveLength(0);
    const chipSpan = screen.getByText("8 of 8 lines unlikely").closest("span[title]");
    expect(chipSpan?.getAttribute("title")).toBe("8 Unlikely on the day");
    expect(screen.getByText("1,000 pcs").className).toContain("whitespace-nowrap");
    expect(screen.getByText("₹1.1 Cr").closest("td")?.className).toContain("whitespace-nowrap");
  });

  it("What-if disables Reset when 0 changes and drops long option status suffix (C2)", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter future={ROUTER_FUTURE} initialEntries={["/whatif?month=2026-12&as_of=2026-12-15"]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const resetBtn = screen.getByRole("button", { name: "Reset" }) as HTMLButtonElement;
    expect(resetBtn.disabled).toBe(true);

    const opt = (await waitFor(() =>
      screen.getByRole("option", { name: /PO-4785/ }),
    )) as HTMLOptionElement;
    expect(opt.value).toBe("PO-4785");
    expect(opt.textContent).not.toContain("(Waiting for approval)");
  });

  it("Day page uses fixed table columns and neutral text when At risk is 0 (C3)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.startsWith("/api/days/")) {
          const base = mockPayload(url) as { orders: Record<string, unknown>[] };
          return new Response(
            JSON.stringify({
              ...base,
              orders: [
                {
                  so_id: "SO-165",
                  customer_id: "C02",
                  customer_name: "Kitchenworks Distributors",
                  due_date: "2026-12-19",
                  planned_qty: 50,
                  built_qty: 0,
                  expected_qty: 50,
                  planned_value: 500_000,
                  built_value: 0,
                  likely_to_build_value: 500_000,
                  expected_value: 500_000,
                  value_at_risk: 0,
                  readiness: 1.0,
                  lines: [
                    {
                      plan_line_id: "PL-Z",
                      fg_code: "CH-90-BS",
                      fg_name: "Chimney 90cm BLDC Silver",
                      planned: 50,
                      built: 0,
                      expected: 50,
                      planned_qty: 50,
                      built_qty: 0,
                      expected_qty: 50,
                      price: 10_000,
                      price_missing: false,
                      planned_value: 500_000,
                      expected_value: 500_000,
                      value_at_risk: 0,
                      readiness: 1.0,
                      day_flag: "On track",
                    },
                  ],
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify(mockPayload(url)), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter future={ROUTER_FUTURE} initialEntries={["/day/2026-12-22?month=2026-12&as_of=2026-12-15"]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("SO-165")).toBeTruthy();
    });
    const table = document.querySelector("table");
    expect(table?.className).toContain("table-fixed");
    const zeroRiskTd = table?.querySelector("tbody td span")?.closest("tr")?.children[3];
    expect(zeroRiskTd?.textContent).toBe("₹0");
    expect(zeroRiskTd?.className).not.toContain("text-[#b91c1c]");
    expect(screen.getAllByText("₹0").every((el) => !el.closest(".text-\\[\\#b91c1c\\]"))).toBe(true);
  });

  it("Back-test More cut-off dates formats dates as short dates (C4)", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter future={ROUTER_FUTURE} initialEntries={["/backtest?month=2026-12&as_of=2026-12-15"]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      const cells = Array.from(document.querySelectorAll("td")).map((td) => td.textContent);
      expect(cells).toContain("Sun 1 Nov");
      expect(cells).toContain("Tue 8 Dec");
    });
  });

  it("Data issues renders D14 cutoff caption and non-splitting D15 currency tokens", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter future={ROUTER_FUTURE} initialEntries={["/data?month=2026-12&as_of=2026-12-15"]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("0 lines differ at this cutoff date")).toBeTruthy();
    });
    const inr = screen.getByText("INR 1160");
    expect(inr.className).toContain("whitespace-nowrap");
    expect(inr.parentElement?.className).toContain("lg:whitespace-nowrap");
    expect(screen.getByText("USD 202").className).toContain("whitespace-nowrap");
    expect(screen.getByText("CNY 196").className).toContain("whitespace-nowrap");
  });
});
