export interface ContextInfo {
  as_of: string;
  month: string;
  plan_version: string;
  plan_status: "final" | "draft" | string;
  snapshot_used: string;
  late_cover_rate: number;
  fitted_on: string[];
}

export interface MetaMonth {
  month: string;
  version: string;
  status: string;
  plan_version: string;
  plan_status: string;
}

export interface MetaPerson {
  id: string;
  person_id: string;
  name: string;
  role: string;
}

export interface MetaResponse {
  months: MetaMonth[];
  as_of_options: string[];
  default_as_of: string;
  default_month: string;
  people: MetaPerson[];
}

export interface RollupMetrics {
  planned_qty: number;
  built_qty: number;
  expected_qty: number;
  planned_value: number;
  built_value: number;
  likely_to_build_value: number;
  expected_value: number;
  value_at_risk: number;
  readiness: number;
}

export interface MonthDayRow extends RollupMetrics {
  build_date: string;
}

export interface ChaseRow {
  rank: number;
  event: string;
  kind: string;
  po_approved?: boolean | null;
  action: string;
  owner: {
    person_id: string;
    name: string;
    role: string;
  };
  value_gain: number;
  needed_by: string;
  orders_affected: { so_id: string; fg_code: string }[];
  po_id: string | null;
  vendor: { id: string; name: string } | null;
  parts: { code: string; name: string }[];
}

export interface MonthResponse extends RollupMetrics {
  context: ContextInfo;
  excluded_cancelled_lines: {
    plan_line_id: string;
    build_date: string;
    so_id: string;
    fg_code: string;
    planned_qty: number;
  }[];
  days: MonthDayRow[];
  lost_by_reason: Record<string, number>;
  top_actions: ChaseRow[];
}

export interface DayLine {
  plan_line_id: string;
  fg_code: string;
  fg_name: string;
  planned: number;
  built: number;
  expected: number;
  planned_qty: number;
  built_qty: number;
  expected_qty: number;
  price: number;
  price_missing: boolean;
  planned_value: number;
  expected_value: number;
  value_at_risk: number;
  readiness: number;
  day_flag: string;
}

export interface DayOrder extends RollupMetrics {
  so_id: string;
  customer_id: string;
  customer_name: string;
  due_date: string | null;
  lines: DayLine[];
}

export interface DayResponse extends RollupMetrics {
  context: ContextInfo;
  date: string;
  orders: DayOrder[];
}

export interface OrderSummaryRow extends RollupMetrics {
  so_id: string;
  customer_name: string;
  due_date: string | null;
  products: number;
  total_lines: number;
  behind_lines: number;
  unlikely_lines: number;
  at_risk_lines: number;
  worst_day_flag: string;
  day_status_summary: string;
}

export interface OrdersListResponse {
  context: ContextInfo;
  orders: OrderSummaryRow[];
}

export interface OrderDetailResponse extends RollupMetrics {
  context: ContextInfo;
  header: {
    so_id: string;
    customer_id: string;
    customer_name: string;
    due_date: string;
    created_at: string;
    status: string;
    order_value: number;
    due_before_created: boolean;
  };
  excluded_cancelled_lines?: number;
  products: (RollupMetrics & {
    so_id: string;
    fg_code: string;
    fg_name: string;
    price_missing: boolean;
    day_flags: string[];
  })[];
}

export interface SupplyLotInfo {
  event: string;
  kind: string;
  po_id: string | null;
  po_approved?: boolean | null;
  ref: string;
  qty_effective: number;
  needed: boolean;
  p: number | null;
}

export interface ProductPartRow {
  rm_code: string;
  rm_name: string;
  qty_per_fg: number;
  pooled: boolean;
  need_total: number;
  free_at_start: number;
  shortfall_units: number;
  shortfall_exact?: number;
  status: string;
  lots: SupplyLotInfo[];
}

export interface ProductDetailResponse extends RollupMetrics {
  context: ContextInfo;
  so_id: string;
  customer_id: string;
  customer_name: string;
  fg_code: string;
  fg_name: string;
  bom_status: string;
  price: number;
  price_missing: boolean;
  lines: {
    plan_line_id: string;
    build_date: string;
    planned_qty: number;
    built_qty: number;
    expected_qty: number;
    planned_value: number;
    expected_value: number;
    value_at_risk: number;
    readiness: number;
    day_flag: string;
  }[];
  parts: ProductPartRow[];
  blocking: ChaseRow[];
}

export interface PoDetailResponse {
  context: ContextInfo;
  header: {
    po_id: string;
    so_id: string;
    currency: string;
    vendor: {
      vendor_id: string;
      name: string;
      lane: string;
      country: string;
      median_promised_lead_days?: number | null;
      median_actual_lead_days?: number | null;
    };
    buyer_id: string;
    buyer_name: string;
    created_at: string;
    approved: boolean;
    approved_at: string;
    age_days: number;
  };
  lines: {
    po_line_id: string;
    rm_code: string;
    rm_name: string;
    qty: number;
    unit_price: number;
    received: number;
    promised_date: string;
    promised_label: string;
    p_arrive_by_month_end: number;
  }[];
  receipts: {
    receipt_id: string;
    po_line_id: string;
    rm_code: string;
    rm_name: string;
    gate_date: string | null;
    grn_date: string;
    qty: number;
    qc_status: string;
    checked_at: string | null;
    qty_passed: number | null;
    qty_rejected: number | null;
    checked_by: string | null;
  }[];
  depends: {
    so_id: string;
    fg_code: string;
    fg_name: string;
    units_at_stake: number;
    value_at_stake: number;
  }[];
}

export interface VendorDetailResponse {
  context: ContextInfo;
  vendor_id: string;
  name: string;
  lane: string;
  country: string;
  po_lines: number;
  pct_received: number;
  median_actual_lead_days: number | null;
  median_promised_lead_days: number | null;
  qc_yield: number;
  vendor_factor: number;
  open_pos: {
    id: string;
    po_id: string;
    so_id: string;
    approved: boolean;
    age: number;
    age_days: number;
    p: number;
  }[];
}

export interface ChaseResponse {
  context: ContextInfo;
  total: number;
  rows: ChaseRow[];
}

export interface WhatIfSupplyOption {
  id: string;
  kind: string;
  po_approved: boolean | null;
  po_id: string;
  so_id: string;
  vendor_id: string;
  vendor_name: string;
  parts: { code: string; name: string }[];
  value_gain: number;
}

export interface WhatIfOptionsResponse {
  context: ContextInfo;
  supplies: WhatIfSupplyOption[];
}

export interface WhatIfResponse {
  context: ContextInfo;
  overrides: Record<string, string>;
  before: { readiness: number; expected_value: number };
  after: { readiness: number; expected_value: number };
  value_delta: number;
  readiness_delta: number;
  changed_lines: {
    plan_line_id: string;
    build_date: string;
    so_id: string;
    customer_name: string;
    fg_code: string;
    fg_name: string;
    planned_qty: number;
    before: number;
    after: number;
    before_qty: number;
    after_qty: number;
    value_delta: number;
  }[];
}

export interface BacktestResponse {
  context: ContextInfo;
  summary: {
    pred_qty: number;
    act_qty: number;
    pred_val: number;
    act_val: number;
    mae_pair: number;
    brier_pair: number;
  };
  late_cover_rate: number;
  fitted_on: string[];
  calibration: {
    bucket: string;
    low: number;
    high: number;
    pairs: number;
    planned: number;
    predicted_mean: number | null;
    actual_mean: number | null;
  }[];
  pairs: {
    so_id: string;
    fg_code: string;
    fg_name: string;
    planned: number;
    predicted: number;
    actual: number;
    price: number;
  }[];
}

export interface BacktestCutoffRow {
  cutoff: string;
  window: string;
  pred_count_pct: number;
  built_count_pct: number;
  pred_value_pct: number;
  built_value_pct: number;
  avg_miss_pts: number;
  pairs: number;
  gap_pts: number;
}

export interface BacktestCutoffsResponse {
  rows: BacktestCutoffRow[];
}

export interface DataIssueItem {
  id: string;
  title: string;
  count: number | Record<string, number | string | boolean>;
  examples: string[];
  rule: string;
  where_shown: string;
}

export interface DataIssuesResponse {
  context: ContextInfo;
  issues: DataIssueItem[];
}

export interface InboxRow {
  row_id: number;
  customer: string;
  so_id: string;
  so_due_date: string;
  so_value: number;
  fg_code: string;
  fg_name: string;
  build_date: string;
  planned_qty: number;
  value_at_risk: number | null;
  rm_code: string;
  rm_name: string;
  qty_needed: number;
  qty_usable: number;
  stage: string;
  stage_order: number;
  owner: string;
  days_in_stage: number;
  root_cause: string;
  severity: "Critical" | "Warning" | "Watch" | string;
  vendor: string | null;
  po_id: string | null;
  var_counted: boolean;
  ledger_usable: number | null;
  usable_mismatch: boolean;
  value_at_risk_missing: boolean;
}

export interface InboxResponse {
  context: ContextInfo;
  rows: InboxRow[];
  summary: {
    totals: {
      rows: number;
      distinct_orders: number;
      value_at_risk: number;
      usable_mismatch_rows: number;
    };
    by_stage: {
      stage: string;
      stage_order: number;
      rows: number;
      distinct_orders: number;
      value_at_risk: number;
    }[];
    by_severity: {
      severity: string;
      rows: number;
      distinct_orders: number;
    }[];
    by_owner: {
      owner: string;
      rows: number;
      critical_rows: number;
      distinct_orders: number;
      bottleneck_value_at_risk: number;
      touched_value_at_risk: number;
    }[];
    note: string;
    by_owner_note: string;
    by_customer: {
      customer: string;
      rows: number;
      distinct_orders: number;
      value_at_risk: number;
    }[];
  };
  facets: {
    customer: string[];
    stage: string[];
    owner: string[];
    severity: string[];
    root_cause: string[];
    vendor: string[];
  };
}
