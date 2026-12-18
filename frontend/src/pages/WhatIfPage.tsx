import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { useScope } from "../scope";
import {
  Breadcrumbs,
  CalculatingSkeleton,
  Card,
  ErrorBanner,
  MoneyText,
} from "../components/Status";
import {
  formatFullRupees,
  formatMoney,
  formatMonthFull,
  formatPieces,
  formatShare,
  formatShortDate,
  formatSignedMoney,
  formatSupplyType,
  tomorrowIso,
} from "../format";

export function WhatIfPage() {
  const { asOf, month, buildHref } = useScope();
  const [searchParams, setSearchParams] = useSearchParams();

  const addParam = searchParams.get("add");
  const dateParam = searchParams.get("date");
  const addKey = `${addParam ?? ""}|${dateParam ?? ""}`;
  const defaultDate = dateParam || tomorrowIso(asOf);

  const [overrides, setOverrides] = useState<Record<string, string>>(() =>
    addParam ? { [addParam]: defaultDate } : {},
  );
  const [supplySearch, setSupplySearch] = useState("");
  const [selectedSupply, setSelectedSupply] = useState(addParam || "");
  const [customDate, setCustomDate] = useState<string | null>(null);
  const [prevAddKey, setPrevAddKey] = useState(addKey);

  if (addKey !== prevAddKey) {
    setPrevAddKey(addKey);
    if (addParam) {
      setOverrides((prev) => ({ ...prev, [addParam]: defaultDate }));
      setSelectedSupply(addParam);
      setCustomDate(dateParam);
    }
  }

  const arrivalDate = customDate ?? defaultDate;

  const optionsQuery = useQuery({
    queryKey: ["whatif-options", asOf, month],
    queryFn: () => api.whatifOptions(asOf, month),
  });

  const supplies = useMemo(
    () => optionsQuery.data?.supplies ?? [],
    [optionsQuery.data?.supplies],
  );

  const filteredSupplies = useMemo(() => {
    const q = supplySearch.trim().toLowerCase();
    const list = q
      ? supplies.filter(
          (s) =>
            s.id.toLowerCase().includes(q) ||
            s.po_id.toLowerCase().includes(q) ||
            s.vendor_name.toLowerCase().includes(q) ||
            s.so_id.toLowerCase().includes(q) ||
            s.parts.some(
              (p) => p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q),
            ),
        )
      : supplies;
    return list;
  }, [supplies, supplySearch]);

  const effectiveSupply = selectedSupply || filteredSupplies[0]?.id || "";

  const sortedOverridesKey = useMemo(
    () =>
      Object.entries(overrides)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k}=${v}`)
        .join("&"),
    [overrides],
  );

  const hasOverrides = Object.keys(overrides).length > 0;

  const simQuery = useQuery({
    queryKey: ["whatif", asOf, month, sortedOverridesKey],
    queryFn: () => api.whatif(asOf, month, overrides),
    enabled: hasOverrides,
  });

  const addOverride = () => {
    const target = effectiveSupply;
    if (!target || !arrivalDate) return;
    setOverrides((prev) => ({ ...prev, [target]: arrivalDate }));
  };

  const removeOverride = (key: string) => {
    setOverrides((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    if (searchParams.get("add") === key) {
      const sp = new URLSearchParams(searchParams);
      sp.delete("add");
      sp.delete("date");
      setSearchParams(sp);
    }
  };

  const resetAll = () => {
    setOverrides({});
    setSupplySearch("");
    setCustomDate(null);
    const sp = new URLSearchParams(searchParams);
    sp.delete("add");
    sp.delete("date");
    setSearchParams(sp);
  };

  const supplyMap = useMemo(
    () => new Map(supplies.map((s) => [s.id, s])),
    [supplies],
  );

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: formatMonthFull(month), to: buildHref("/") },
          { label: "What if" },
        ]}
      />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[40px] leading-tight font-bold text-slate-900">What-if simulator</h1>
          <p className="text-base text-slate-600 mt-1">
            Test what happens to {formatMonthFull(month)} readiness when specific deliveries arrive on a new date
          </p>
        </div>
        <button
          type="button"
          onClick={resetAll}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-base font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
        >
          Reset
        </button>
      </div>

      <Card title="Choose a supply change">
        {optionsQuery.error ? (
          <ErrorBanner message={(optionsQuery.error as Error).message} />
        ) : !optionsQuery.isLoading && supplies.length === 0 ? (
          <p className="text-base text-slate-600">
            No open supply lots available for simulation.
          </p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          <label className="lg:col-span-4 block">
            <span className="block text-sm font-medium text-slate-700 mb-1">
              Search PO, supplier or part
            </span>
            <input
              type="search"
              value={supplySearch}
              onChange={(e) => setSupplySearch(e.target.value)}
              placeholder="e.g. PO-4785, Pearl River, motor…"
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-base focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </label>

          <label className="lg:col-span-5 block">
            <span className="block text-sm font-medium text-slate-700 mb-1">Supply</span>
            <select
              aria-label="Supply selection"
              value={effectiveSupply}
              onChange={(e) => setSelectedSupply(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700"
            >
              {filteredSupplies.slice(0, 100).map((opt) => {
                const partNames = opt.parts.map((p) => p.name).join(", ");
                const gainTxt = opt.value_gain > 0 ? ` · ${formatSignedMoney(opt.value_gain)}` : "";
                return (
                  <option key={opt.id} value={opt.id}>
                    {opt.id} — {opt.vendor_name} — {partNames} ({formatSupplyType(opt.kind, opt.po_approved)})
                    {gainTxt}
                  </option>
                );
              })}
            </select>
          </label>

          <label className="lg:col-span-2 block">
            <span className="block text-sm font-medium text-slate-700 mb-1">Arrives on</span>
            <input
              type="date"
              aria-label="Arrival date"
              value={arrivalDate}
              onChange={(e) => setCustomDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </label>

          <div className="lg:col-span-1">
              <button
                type="button"
                onClick={addOverride}
                className="w-full rounded-lg bg-blue-700 px-4 py-2 text-base font-semibold text-white hover:bg-blue-800 cursor-pointer"
              >
                Add
              </button>
            </div>
          </div>
        )}

        {Object.keys(overrides).length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {Object.entries(overrides).map(([key, dt]) => {
              const info = supplyMap.get(key);
              const desc = info ? `${key} (${info.vendor_name})` : key;
              return (
                <span
                  key={key}
                  className="inline-flex items-center gap-2 rounded-full bg-blue-50 border border-blue-200 px-3.5 py-1 text-sm font-medium text-blue-900"
                >
                  <span>
                    {desc} arrives {formatShortDate(dt)}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${key}`}
                    onClick={() => removeOverride(key)}
                    className="text-blue-700 hover:text-blue-900 font-bold cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              );
            })}
          </div>
        )}
      </Card>

      {!hasOverrides ? (
        <Card>
          <p className="text-lg text-slate-700">
            Pick a delivery and a date, then press Add to see what it changes.
          </p>
        </Card>
      ) : simQuery.isLoading ? (
        <CalculatingSkeleton />
      ) : simQuery.error ? (
        <ErrorBanner message={(simQuery.error as Error).message} />
      ) : simQuery.data ? (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card className="md:col-span-2">
              <div className="text-sm font-semibold text-slate-600">Before → After</div>
              <div className="mt-2 flex flex-wrap items-baseline gap-4 text-[48px] leading-tight font-bold tabular-nums">
                <span className="text-slate-700">{formatShare(simQuery.data.before.readiness)}</span>
                <span className="text-slate-400">→</span>
                <span className="text-[#15803d]">{formatShare(simQuery.data.after.readiness)}</span>
              </div>
              <p className="mt-2 text-base text-slate-700">
                Likely value moves from{" "}
                <MoneyText value={simQuery.data.before.expected_value} className="font-semibold" /> to{" "}
                <MoneyText value={simQuery.data.after.expected_value} className="font-semibold text-[#15803d]" />
              </p>
            </Card>

            <Card className="border-[#bbf7d0] bg-[#f0fdf4]/40 flex flex-col justify-center">
              <div className="text-sm font-semibold text-[#15803d]">Plan value gained</div>
              <div
                title={formatFullRupees(simQuery.data.value_delta)}
                className="mt-2 text-[40px] leading-tight font-bold text-[#15803d] tabular-nums"
              >
                {simQuery.data.value_delta >= 0
                  ? `${formatSignedMoney(simQuery.data.value_delta)} likely`
                  : `${formatMoney(simQuery.data.value_delta)} likely`}
              </div>
            </Card>
          </div>

          <Card title="Changed plan lines">
            {simQuery.data.changed_lines.length === 0 ? (
              <p className="text-slate-600">
                Add one or more supply arrival dates above to see which plan lines improve.
              </p>
            ) : (
              <div tabIndex={0} className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-sm text-slate-600">
                      <th className="py-2.5 pr-4 font-semibold">Order</th>
                      <th className="py-2.5 pr-4 font-semibold">Customer</th>
                      <th className="py-2.5 pr-4 font-semibold">Product</th>
                      <th className="py-2.5 pr-4 font-semibold">Build date</th>
                      <th className="py-2.5 pr-4 font-semibold text-right">Planned</th>
                      <th className="py-2.5 pr-4 font-semibold text-right">Before</th>
                      <th className="py-2.5 pr-4 font-semibold text-right">After</th>
                      <th className="py-2.5 font-semibold text-right">Gain</th>
                    </tr>
                  </thead>
                  <tbody>
                    {simQuery.data.changed_lines.map((line) => (
                      <tr key={line.plan_line_id} className="border-b border-slate-100">
                        <td className="py-3 pr-4 whitespace-nowrap">
                          <Link
                            to={buildHref(`/orders/${line.so_id}`)}
                            className="text-blue-700 hover:underline font-semibold"
                          >
                            {line.so_id}
                          </Link>
                        </td>
                        <td className="py-3 pr-4 text-slate-800">{line.customer_name}</td>
                        <td className="py-3 pr-4">
                          <Link
                            to={buildHref(`/orders/${line.so_id}/products/${line.fg_code}`)}
                            className="text-blue-700 hover:underline font-medium"
                          >
                            {line.fg_name}
                          </Link>
                        </td>
                        <td className="py-3 pr-4 text-slate-700 whitespace-nowrap">
                          {formatShortDate(line.build_date)}
                        </td>
                        <td className="py-3 pr-4 text-right tabular-nums">
                          {formatPieces(line.planned_qty)}
                        </td>
                        <td className="py-3 pr-4 text-right text-slate-700">
                          <MoneyText value={line.before} />
                        </td>
                        <td className="py-3 pr-4 text-right font-medium text-slate-900">
                          <MoneyText value={line.after} />
                        </td>
                        <td
                          title={formatFullRupees(line.value_delta)}
                          className="py-3 text-right font-semibold text-[#15803d] tabular-nums"
                        >
                          {formatSignedMoney(line.value_delta)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}
