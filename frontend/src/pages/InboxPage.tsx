import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api";
import { buildInboxCsv, downloadCsv } from "../csv";
import { useScope } from "../scope";
import {
  Breadcrumbs,
  CalculatingSkeleton,
  Card,
  ErrorBanner,
  MoneyText,
  StatusChip,
} from "../components/Status";
import { severityTone } from "../tones";
import {
  allocatePartsToTotal,
  formatFullRupees,
  formatMoney,
  formatPieces,
  formatShortDate,
} from "../format";
import type { InboxRow } from "../types";

const SEV_RANK: Record<string, number> = { Critical: 0, Warning: 1, Watch: 2 };

function useIsNarrowScreen(): boolean {
  const [narrow, setNarrow] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 767px)").matches
      : false,
  );
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 767px)");
    const onChange = () => setNarrow(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return narrow;
}

function renderBarEndLabel(props: {
  x?: number | string;
  y?: number | string;
  width?: number | string;
  height?: number | string;
  value?: number | string;
}) {
  const x = Number(props.x ?? 0);
  const y = Number(props.y ?? 0);
  const width = Number(props.width ?? 0);
  const height = Number(props.height ?? 0);
  return (
    <text
      x={x + width + 8}
      y={y + height / 2}
      dominantBaseline="central"
      textAnchor="start"
      fill="#0f172a"
      fontSize={14}
      fontWeight={500}
    >
      {props.value}
    </text>
  );
}

export function InboxPage() {
  const { asOf, month, buildHref } = useScope();
  const [searchParams, setSearchParams] = useSearchParams();
  const isNarrow = useIsNarrowScreen();

  const mode = searchParams.get("mode") === "mylist" ? "mylist" : "overview";
  const ownerParam = searchParams.get("owner") || "";

  const [stageFilter, setStageFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");
  const [customerFilter, setCustomerFilter] = useState("");
  const [vendorFilter, setVendorFilter] = useState("");
  const [rootCauseFilter, setRootCauseFilter] = useState("");
  const [search, setSearch] = useState("");
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({});
  const [defaultExpanded, setDefaultExpanded] = useState(true);

  const query = useQuery({
    queryKey: ["inbox", asOf, month],
    queryFn: () => api.inbox(asOf, month),
  });

  const setUrlParam = (updates: Record<string, string>) => {
    const sp = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(updates)) {
      if (v) sp.set(k, v);
      else sp.delete(k);
    }
    setSearchParams(sp);
  };

  const data = query.data;
  const rows = useMemo(() => data?.rows ?? [], [data?.rows]);

  const myOwnerRows = useMemo(() => {
    if (!ownerParam) return rows;
    return rows.filter((r) => r.owner === ownerParam);
  }, [rows, ownerParam]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return myOwnerRows.filter((r) => {
      if (stageFilter && r.stage !== stageFilter) return false;
      if (severityFilter && r.severity !== severityFilter) return false;
      if (customerFilter && r.customer !== customerFilter) return false;
      if (vendorFilter && r.vendor !== vendorFilter) return false;
      if (rootCauseFilter && r.root_cause !== rootCauseFilter) return false;
      if (q) {
        const hit =
          r.so_id.toLowerCase().includes(q) ||
          r.customer.toLowerCase().includes(q) ||
          r.fg_code.toLowerCase().includes(q) ||
          r.fg_name.toLowerCase().includes(q) ||
          r.rm_code.toLowerCase().includes(q) ||
          r.rm_name.toLowerCase().includes(q) ||
          (r.po_id ?? "").toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [myOwnerRows, stageFilter, severityFilter, customerFilter, vendorFilter, rootCauseFilter, search]);

  const stageCounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = myOwnerRows.filter((r) => {
      if (severityFilter && r.severity !== severityFilter) return false;
      if (customerFilter && r.customer !== customerFilter) return false;
      if (vendorFilter && r.vendor !== vendorFilter) return false;
      if (rootCauseFilter && r.root_cause !== rootCauseFilter) return false;
      if (q) {
        const hit =
          r.so_id.toLowerCase().includes(q) ||
          r.customer.toLowerCase().includes(q) ||
          r.fg_code.toLowerCase().includes(q) ||
          r.fg_name.toLowerCase().includes(q) ||
          r.rm_code.toLowerCase().includes(q) ||
          r.rm_name.toLowerCase().includes(q) ||
          (r.po_id ?? "").toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
    const map: Record<string, number> = {};
    for (const r of base) map[r.stage] = (map[r.stage] ?? 0) + 1;
    return map;
  }, [myOwnerRows, severityFilter, customerFilter, vendorFilter, rootCauseFilter, search]);

  const severityCounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = myOwnerRows.filter((r) => {
      if (stageFilter && r.stage !== stageFilter) return false;
      if (customerFilter && r.customer !== customerFilter) return false;
      if (vendorFilter && r.vendor !== vendorFilter) return false;
      if (rootCauseFilter && r.root_cause !== rootCauseFilter) return false;
      if (q) {
        const hit =
          r.so_id.toLowerCase().includes(q) ||
          r.customer.toLowerCase().includes(q) ||
          r.fg_code.toLowerCase().includes(q) ||
          r.fg_name.toLowerCase().includes(q) ||
          r.rm_code.toLowerCase().includes(q) ||
          r.rm_name.toLowerCase().includes(q) ||
          (r.po_id ?? "").toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
    const map: Record<string, number> = {};
    for (const r of base) map[r.severity] = (map[r.severity] ?? 0) + 1;
    return map;
  }, [myOwnerRows, stageFilter, customerFilter, vendorFilter, rootCauseFilter, search]);

  const callFirstSuppliers = useMemo(() => {
    const map = new Map<
      string,
      { vendor: string; critical: number; rows: number; varSum: number }
    >();
    const countedTriples = new Set<string>();
    for (const r of myOwnerRows) {
      if (!r.vendor) continue;
      const cur = map.get(r.vendor) ?? { vendor: r.vendor, critical: 0, rows: 0, varSum: 0 };
      cur.rows += 1;
      if (r.severity === "Critical") cur.critical += 1;
      const tkey = `${r.vendor}::${r.so_id}::${r.fg_code}::${r.build_date}`;
      if (!countedTriples.has(tkey) && r.value_at_risk) {
        countedTriples.add(tkey);
        cur.varSum += r.value_at_risk;
      }
      map.set(r.vendor, cur);
    }
    return Array.from(map.values()).sort(
      (a, b) => b.critical - a.critical || b.varSum - a.varSum || a.vendor.localeCompare(b.vendor),
    );
  }, [myOwnerRows]);

  const tree = useMemo(() => {
    interface ProductNode {
      key: string;
      fg_code: string;
      fg_name: string;
      build_date: string;
      var_value: number;
      rows: InboxRow[];
    }
    interface OrderNode {
      key: string;
      so_id: string;
      so_due_date: string;
      so_value: number;
      var_value: number;
      rowCount: number;
      products: Map<string, ProductNode>;
    }
    interface CustomerNode {
      key: string;
      customer: string;
      var_value: number;
      rowCount: number;
      orders: Map<string, OrderNode>;
    }

    const customers = new Map<string, CustomerNode>();
    const seenTriple = new Set<string>();

    for (const r of filteredRows) {
      const cNode = customers.get(r.customer) ?? {
        key: `c:${r.customer}`,
        customer: r.customer,
        var_value: 0,
        rowCount: 0,
        orders: new Map<string, OrderNode>(),
      };
      customers.set(r.customer, cNode);

      const oNode = cNode.orders.get(r.so_id) ?? {
        key: `o:${r.customer}:${r.so_id}`,
        so_id: r.so_id,
        so_due_date: r.so_due_date,
        so_value: r.so_value,
        var_value: 0,
        rowCount: 0,
        products: new Map<string, ProductNode>(),
      };
      cNode.orders.set(r.so_id, oNode);

      const pKey = `${r.fg_code}::${r.build_date}`;
      const pNode = oNode.products.get(pKey) ?? {
        key: `p:${r.so_id}:${pKey}`,
        fg_code: r.fg_code,
        fg_name: r.fg_name,
        build_date: r.build_date,
        var_value: 0,
        rows: [],
      };
      oNode.products.set(pKey, pNode);

      pNode.rows.push(r);
      oNode.rowCount += 1;
      cNode.rowCount += 1;

      const tkey = `${r.so_id}::${r.fg_code}::${r.build_date}`;
      if (!seenTriple.has(tkey) && r.value_at_risk) {
        seenTriple.add(tkey);
        pNode.var_value += r.value_at_risk;
        oNode.var_value += r.value_at_risk;
        cNode.var_value += r.value_at_risk;
      }
    }

    const out = Array.from(customers.values())
      .map((c) => ({
        ...c,
        orders: Array.from(c.orders.values())
          .map((o) => ({
            ...o,
            products: Array.from(o.products.values())
              .map((p) => ({
                ...p,
                rows: [...p.rows].sort(
                  (a, b) =>
                    (SEV_RANK[a.severity] ?? 9) - (SEV_RANK[b.severity] ?? 9) ||
                    b.days_in_stage - a.days_in_stage,
                ),
              }))
              .sort((a, b) => b.var_value - a.var_value),
          }))
          .sort((a, b) => b.var_value - a.var_value),
      }))
      .sort((a, b) => b.var_value - a.var_value);

    return out;
  }, [filteredRows]);

  if (query.isLoading) return <CalculatingSkeleton />;
  if (query.error) return <ErrorBanner message={(query.error as Error).message} />;
  if (!data) return null;

  const { summary, facets } = data;
  const allocatedStageValues = allocatePartsToTotal(
    summary.by_stage.map((s) => s.value_at_risk),
    summary.totals.value_at_risk,
  );
  const allocatedCustomerValues = allocatePartsToTotal(
    summary.by_customer.map((c) => c.value_at_risk),
    summary.totals.value_at_risk,
  );
  const customerChartData = summary.by_customer.map((c, idx) => ({
    ...c,
    displayLabel: formatMoney(allocatedCustomerValues[idx] ?? c.value_at_risk),
  }));
  const ownerChartData = summary.by_owner.map((o) => ({
    ...o,
    displayLabel: formatMoney(o.bottleneck_value_at_risk),
  }));

  const isNodeOpen = (key: string) => expandedNodes[key] ?? defaultExpanded;
  const toggleNode = (key: string) =>
    setExpandedNodes((prev) => ({ ...prev, [key]: !(prev[key] ?? defaultExpanded) }));

  const setAllExpanded = (val: boolean) => {
    setDefaultExpanded(val);
    setExpandedNodes({});
  };

  return (
    <div className="space-y-6">
      <Breadcrumbs items={[{ label: "Value Chain Inbox" }]} />

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[40px] leading-tight font-bold text-slate-900">Value Chain Inbox</h1>
          <p className="text-base text-slate-600 mt-1">
            Open material problems between sales orders and stores
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {mode === "mylist" && (
            <button
              type="button"
              onClick={() => {
                const ownerSlug = (ownerParam || "all_owners").trim().replace(/\s+/g, "_");
                downloadCsv(`inbox_${ownerSlug}_${asOf}.csv`, buildInboxCsv(filteredRows));
              }}
              disabled={filteredRows.length === 0}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-base font-medium text-slate-800 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              Download CSV
            </button>
          )}

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
          <button
            type="button"
            onClick={() => setUrlParam({ mode: "overview" })}
            className={`px-4 py-2 rounded-md text-base font-medium cursor-pointer ${
              mode === "overview" ? "bg-blue-700 text-white" : "text-slate-700 hover:bg-slate-200/70"
            }`}
          >
            Overview
          </button>
          <button
            type="button"
            onClick={() => setUrlParam({ mode: "mylist" })}
            className={`px-4 py-2 rounded-md text-base font-medium cursor-pointer ${
              mode === "mylist" ? "bg-blue-700 text-white" : "text-slate-700 hover:bg-slate-200/70"
            }`}
          >
            My list
          </button>
        </div>
        </div>
      </div>

      {mode === "overview" ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card>
              <div className="text-sm font-semibold text-slate-600">Open problems</div>
              <div className="mt-2 text-[40px] leading-tight font-bold text-slate-900 tabular-nums">
                {summary.totals.rows} open problems
              </div>
            </Card>
            <Card>
              <div className="text-sm font-semibold text-slate-600">Orders affected</div>
              <div className="mt-2 text-[40px] leading-tight font-bold text-slate-900 tabular-nums">
                {summary.totals.distinct_orders} orders
              </div>
            </Card>
            <Card className="border-[#fecaca] bg-[#fef2f2]/50">
              <div className="text-sm font-semibold text-[#b91c1c]">Total at risk</div>
              <div className="mt-2 text-[40px] leading-tight font-bold text-[#b91c1c] tabular-nums">
                <MoneyText value={summary.totals.value_at_risk} /> at risk
              </div>
            </Card>
          </div>

          <Card title="Pipeline stages" subtitle="Click any stage to filter My list">
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
              {summary.by_stage.map((st, idx) => (
                <button
                  key={st.stage}
                  type="button"
                  onClick={() => {
                    setStageFilter(st.stage);
                    setUrlParam({ mode: "mylist" });
                  }}
                  className="text-left rounded-xl border border-slate-200 bg-white hover:border-blue-700 hover:bg-blue-50/40 p-3.5 transition-colors cursor-pointer"
                >
                  <div className="text-sm font-semibold text-slate-500">Stage {st.stage_order}</div>
                  <div className="mt-1 font-semibold text-slate-900 text-sm leading-snug">
                    {st.stage}
                  </div>
                  <div className="mt-2 text-xl font-bold text-slate-900 tabular-nums">{st.rows}</div>
                  <div
                    title={formatFullRupees(st.value_at_risk)}
                    className="text-sm font-medium text-[#b91c1c] tabular-nums"
                  >
                    {formatMoney(allocatedStageValues[idx] ?? st.value_at_risk)}
                  </div>
                </button>
              ))}
            </div>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card title="At risk by customer" subtitle="Counted once per product and build date">
              {isNarrow ? (
                <div className="space-y-3">
                  {customerChartData.map((row) => {
                    const maxVal = Math.max(1, ...customerChartData.map((r) => r.value_at_risk));
                    const pct = Math.max(2, Math.round((row.value_at_risk / maxVal) * 100));
                    return (
                      <div key={row.customer} title={`${row.customer}: ${formatFullRupees(row.value_at_risk)}`}>
                        <div className="flex items-baseline justify-between gap-2 text-sm">
                          <span className="font-medium text-slate-900 truncate">{row.customer}</span>
                          <span className="font-semibold text-slate-900 tabular-nums shrink-0">
                            {row.displayLabel}
                          </span>
                        </div>
                        <div className="mt-1 h-3 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div className="h-full rounded-full bg-[#b91c1c]" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={customerChartData}
                      layout="vertical"
                      margin={{ top: 4, right: 96, left: 16, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                      <XAxis
                        type="number"
                        tickFormatter={(v: number) => formatMoney(v)}
                        tick={{ fill: "#334155", fontSize: 14 }}
                      />
                      <YAxis
                        type="category"
                        dataKey="customer"
                        width={190}
                        tick={{ fill: "#0f172a", fontSize: 14 }}
                      />
                      <Tooltip formatter={(val) => formatFullRupees(Number(val))} />
                      <Bar dataKey="value_at_risk" name="At risk" fill="#b91c1c" radius={[0, 4, 4, 0]} isAnimationActive={false}>
                        <LabelList dataKey="displayLabel" content={renderBarEndLabel} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card title="Who holds the most">
              {isNarrow ? (
                <div className="space-y-3">
                  {ownerChartData.map((row) => {
                    const maxVal = Math.max(
                      1,
                      ...ownerChartData.map((r) => r.bottleneck_value_at_risk),
                    );
                    const pct = Math.max(
                      2,
                      Math.round((row.bottleneck_value_at_risk / maxVal) * 100),
                    );
                    return (
                      <div
                        key={row.owner}
                        title={`${row.owner}: ${formatFullRupees(row.bottleneck_value_at_risk)}`}
                      >
                        <div className="flex items-baseline justify-between gap-2 text-sm">
                          <span className="font-medium text-slate-900 truncate">{row.owner}</span>
                          <span className="font-semibold text-slate-900 tabular-nums shrink-0">
                            {row.displayLabel}
                          </span>
                        </div>
                        <div className="mt-1 h-3 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div className="h-full rounded-full bg-[#1d4ed8]" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={ownerChartData}
                      layout="vertical"
                      margin={{ top: 4, right: 96, left: 16, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                      <XAxis
                        type="number"
                        tickFormatter={(v: number) => formatMoney(v)}
                        tick={{ fill: "#334155", fontSize: 14 }}
                      />
                      <YAxis
                        type="category"
                        dataKey="owner"
                        width={135}
                        tick={{ fill: "#0f172a", fontSize: 14 }}
                      />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const row = payload[0].payload as InboxRow & {
                            owner: string;
                            bottleneck_value_at_risk: number;
                            touched_value_at_risk: number;
                          };
                          return (
                            <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm text-sm">
                              <div className="font-semibold text-slate-900">{row.owner}</div>
                              <div className="text-[#b91c1c] mt-1">
                                Primary bottleneck: {formatFullRupees(row.bottleneck_value_at_risk)}
                              </div>
                              <div className="text-slate-600">
                                All touched orders: {formatFullRupees(row.touched_value_at_risk)}
                              </div>
                            </div>
                          );
                        }}
                      />
                      <Bar
                        dataKey="bottleneck_value_at_risk"
                        name="Primary bottleneck at risk"
                        fill="#1d4ed8"
                        radius={[0, 4, 4, 0]}
                        isAnimationActive={false}
                      >
                        <LabelList dataKey="displayLabel" content={renderBarEndLabel} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
              <p className="mt-3 text-sm text-slate-600">{summary.by_owner_note}</p>
            </Card>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-9 space-y-4">
            <Card>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-2 font-medium text-slate-800">
                  <span>I am</span>
                  <select
                    aria-label="I am owner"
                    value={ownerParam}
                    onChange={(e) => setUrlParam({ owner: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-base text-slate-900"
                  >
                    <option value="">All owners</option>
                    {facets.owner.map((ow) => (
                      <option key={ow} value={ow}>
                        {ow}
                      </option>
                    ))}
                  </select>
                </label>

                <select
                  aria-label="Filter customer"
                  value={customerFilter}
                  onChange={(e) => setCustomerFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
                >
                  <option value="">All customers</option>
                  {facets.customer.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter supplier"
                  value={vendorFilter}
                  onChange={(e) => setVendorFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
                >
                  <option value="">All suppliers</option>
                  {facets.vendor.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter root cause"
                  value={rootCauseFilter}
                  onChange={(e) => setRootCauseFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
                >
                  <option value="">All causes</option>
                  {facets.root_cause.map((rc) => (
                    <option key={rc} value={rc}>
                      {rc}
                    </option>
                  ))}
                </select>

                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search order, part, product, PO…"
                  className="flex-1 min-w-52 rounded-lg border border-slate-300 px-3 py-1.5 text-base"
                />
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStageFilter("")}
                  className={`px-3 py-1 rounded-full text-sm font-medium cursor-pointer ${
                    stageFilter === "" ? "bg-blue-700 text-white" : "bg-slate-100 text-slate-800"
                  }`}
                >
                  All stages ({Object.values(stageCounts).reduce((a, b) => a + b, 0)})
                </button>
                {facets.stage.map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStageFilter(stageFilter === st ? "" : st)}
                    className={`px-3 py-1 rounded-full text-sm font-medium cursor-pointer ${
                      stageFilter === st ? "bg-blue-700 text-white" : "bg-slate-100 text-slate-800"
                    }`}
                  >
                    {st} ({stageCounts[st] ?? 0})
                  </button>
                ))}
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {facets.severity.map((sev) => (
                    <button
                      key={sev}
                      type="button"
                      onClick={() => setSeverityFilter(severityFilter === sev ? "" : sev)}
                      className={`px-3 py-1 rounded-full text-sm font-medium border cursor-pointer ${
                        severityFilter === sev
                          ? "bg-blue-700 text-white border-blue-700"
                          : "bg-white text-slate-800 border-slate-300"
                      }`}
                    >
                      {sev} ({severityCounts[sev] ?? 0})
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-3 text-sm">
                  <button
                    type="button"
                    onClick={() => setAllExpanded(true)}
                    className="text-blue-700 hover:underline font-medium cursor-pointer"
                  >
                    Expand all
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllExpanded(false)}
                    className="text-blue-700 hover:underline font-medium cursor-pointer"
                  >
                    Collapse all
                  </button>
                </div>
              </div>
            </Card>

            <p className="text-sm text-slate-600 px-1">
              Every item you own. An order can also appear on other people&apos;s lists.
            </p>

            <div className="space-y-3">
              {tree.map((cust) => {
                const cOpen = isNodeOpen(cust.key);
                return (
                  <Card key={cust.key} className="p-4 max-md:p-3">
                    <button
                      type="button"
                      onClick={() => toggleNode(cust.key)}
                      className="w-full flex flex-wrap items-center justify-between gap-3 text-left cursor-pointer"
                    >
                      <div className="font-bold text-lg text-slate-900">
                        <span className="inline-block w-5 text-slate-500">{cOpen ? "▾" : "▸"}</span>
                        {cust.customer}
                      </div>
                      <div className="flex items-center gap-4 text-sm">
                        <span className="text-slate-600">
                          {cust.rowCount} {cust.rowCount === 1 ? "item" : "items"}
                        </span>
                        <span className="font-semibold text-[#b91c1c]">
                          At risk <MoneyText value={cust.var_value} />
                        </span>
                      </div>
                    </button>

                    {cOpen && (
                      <div className="mt-3 space-y-3 pl-2 md:pl-5 border-l-2 border-slate-200">
                        {cust.orders.map((ord) => {
                          const oOpen = isNodeOpen(ord.key);
                          return (
                            <div key={ord.key} className="space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => toggleNode(ord.key)}
                                  className="font-semibold text-slate-900 text-left cursor-pointer"
                                >
                                  <span className="inline-block w-5 text-slate-500">
                                    {oOpen ? "▾" : "▸"}
                                  </span>
                                  {ord.so_id} · Due {formatShortDate(ord.so_due_date)} · Order{" "}
                                  <MoneyText value={ord.so_value} />
                                </button>
                                <span className="text-sm font-semibold text-[#b91c1c]">
                                  {ord.rowCount} {ord.rowCount === 1 ? "item" : "items"} · <MoneyText value={ord.var_value} />
                                </span>
                              </div>

                              {oOpen && (
                                <div className="pl-2 md:pl-5 space-y-2 border-l border-slate-200">
                                  {ord.products.map((prod) => {
                                    const pOpen = isNodeOpen(prod.key);
                                    return (
                                      <div key={prod.key} className="rounded-lg border border-slate-200 p-3">
                                        <button
                                          type="button"
                                          onClick={() => toggleNode(prod.key)}
                                          className="w-full flex flex-wrap items-center justify-between gap-2 text-left cursor-pointer"
                                        >
                                          <span className="font-medium text-slate-900">
                                            <span className="inline-block w-4 text-slate-500">
                                              {pOpen ? "▾" : "▸"}
                                            </span>
                                            {prod.fg_name} ({prod.fg_code}) · Build{" "}
                                            {formatShortDate(prod.build_date)}
                                          </span>
                                          <span className="text-sm font-semibold text-[#b91c1c]">
                                            {prod.rows.length} {prod.rows.length === 1 ? "part" : "parts"} · <MoneyText value={prod.var_value} />
                                          </span>
                                        </button>

                                        {pOpen && (
                                          <div tabIndex={0} className="mt-2 overflow-x-auto">
                                            <table className="w-full text-left border-collapse">
                                              <thead>
                                                <tr className="border-b border-slate-200 text-sm text-slate-600">
                                                  <th className="py-1.5 pr-3 font-semibold">Part</th>
                                                  <th className="py-1.5 pr-3 font-semibold text-right">Needed vs usable</th>
                                                  <th className="py-1.5 pr-3 font-semibold">Stage</th>
                                                  <th className="py-1.5 pr-3 font-semibold text-right">Days</th>
                                                  <th className="py-1.5 pr-3 font-semibold">Cause</th>
                                                  <th className="py-1.5 pr-3 font-semibold">Severity</th>
                                                  <th className="py-1.5 pr-3 font-semibold">Supplier</th>
                                                  <th className="py-1.5 font-semibold">PO</th>
                                                </tr>
                                              </thead>
                                              <tbody>
                                                {prod.rows.map((item) => (
                                                  <tr key={item.row_id} className="border-b border-slate-100 last:border-b-0">
                                                    <td className="py-2 pr-3">
                                                      <div className="font-medium text-slate-900">{item.rm_name}</div>
                                                      <div className="text-sm text-slate-500">{item.rm_code}</div>
                                                      {item.usable_mismatch && (
                                                        <div className="mt-1">
                                                          <StatusChip
                                                            tone="amber"
                                                            label="Stock may exist"
                                                            title="Our stock check shows enough of this part; the inbox export shows 0."
                                                          />
                                                        </div>
                                                      )}
                                                    </td>
                                                    <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">
                                                      {formatPieces(item.qty_needed)} vs{" "}
                                                      {formatPieces(item.qty_usable)}
                                                    </td>
                                                    <td className="py-2 pr-3 text-slate-800 whitespace-nowrap">
                                                      {item.stage}
                                                    </td>
                                                    <td className="py-2 pr-3 text-right tabular-nums">
                                                      {item.days_in_stage}d
                                                    </td>
                                                    <td className="py-2 pr-3 text-slate-700">
                                                      {item.root_cause}
                                                    </td>
                                                    <td className="py-2 pr-3">
                                                      <StatusChip
                                                        tone={severityTone(item.severity)}
                                                        label={item.severity}
                                                      />
                                                    </td>
                                                    <td className="py-2 pr-3 text-slate-700">
                                                      {item.vendor ?? "—"}
                                                    </td>
                                                    <td className="py-2 whitespace-nowrap">
                                                      {item.po_id ? (
                                                        <Link
                                                          to={buildHref(`/pos/${item.po_id}`)}
                                                          className="text-blue-700 hover:underline font-medium"
                                                        >
                                                          {item.po_id}
                                                        </Link>
                                                      ) : (
                                                        "—"
                                                      )}
                                                    </td>
                                                  </tr>
                                                ))}
                                              </tbody>
                                            </table>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </Card>
                );
              })}

              {tree.length === 0 && (
                <Card>
                  <p className="text-slate-600">No inbox items match the active filters.</p>
                </Card>
              )}
            </div>
          </div>

          <div className="lg:col-span-3">
            <Card
              title="Call first"
              subtitle={
                ownerParam
                  ? `Top suppliers for ${ownerParam} · Values overlap across suppliers.`
                  : "Top suppliers by critical rows · Values overlap across suppliers."
              }
            >
              <div className="space-y-3">
                {callFirstSuppliers.slice(0, 10).map((sup) => (
                  <div
                    key={sup.vendor}
                    className="rounded-lg border border-slate-200 p-3 text-sm"
                  >
                    <div className="font-semibold text-slate-900">{sup.vendor}</div>
                    <div className="mt-1 text-slate-700">
                      <span className="text-[#b91c1c] font-semibold">{sup.critical} critical</span> ·{" "}
                      <MoneyText value={sup.varSum} className="font-semibold" />
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
