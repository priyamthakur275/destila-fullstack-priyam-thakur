import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { buildChaseCsv, downloadCsv } from "../csv";
import { useScope } from "../scope";
import {
  Breadcrumbs,
  CalculatingSkeleton,
  Card,
  ErrorBanner,
  StatusChip,
} from "../components/Status";
import {
  formatFullRupees,
  formatMonthFull,
  formatShortDate,
  formatSignedMoney,
  formatSupplyType,
  tomorrowIso,
} from "../format";

const TYPE_OPTIONS = [
  "With supplier",
  "Waiting for approval",
  "Balance due",
  "In quality check",
  "No PO yet",
  "Design not approved",
] as const;

export function ChasePage() {
  const { asOf, month, buildHref } = useScope();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const highlightEvent = searchParams.get("highlight") || "";
  const [ownerFilter, setOwnerFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [search, setSearch] = useState("");

  const query = useQuery({
    queryKey: ["chase", asOf, month],
    queryFn: () => api.chase(asOf, month, 500),
  });

  const rows = useMemo(() => query.data?.rows ?? [], [query.data?.rows]);

  const ownerOptions = useMemo(() => {
    const names = new Set(rows.map((r) => r.owner.name));
    return Array.from(names).sort();
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (ownerFilter && r.owner.name !== ownerFilter) return false;
      const typeLabel = formatSupplyType(r.kind, r.po_approved);
      if (typeFilter && typeLabel !== typeFilter) return false;
      if (q) {
        const hit =
          r.action.toLowerCase().includes(q) ||
          r.owner.name.toLowerCase().includes(q) ||
          (r.po_id ?? "").toLowerCase().includes(q) ||
          (r.vendor?.name ?? "").toLowerCase().includes(q) ||
          r.orders_affected.some(
            (o) => o.so_id.toLowerCase().includes(q) || o.fg_code.toLowerCase().includes(q),
          ) ||
          r.parts.some(
            (p) => p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q),
          );
        if (!hit) return false;
      }
      return true;
    });
  }, [rows, ownerFilter, typeFilter, search]);

  if (query.isLoading) return <CalculatingSkeleton />;
  if (query.error) return <ErrorBanner message={(query.error as Error).message} />;

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: formatMonthFull(month), to: buildHref("/") },
          { label: "Chase list" },
        ]}
      />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[40px] leading-tight font-bold text-slate-900">Chase list</h1>
          <p className="text-base text-slate-600 mt-1">
            {filtered.length} of {rows.length} ranked actions for {formatMonthFull(month)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Filter by owner"
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700"
          >
            <option value="">All owners</option>
            {ownerOptions.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700"
          >
            <option value="">All types</option>
            {TYPE_OPTIONS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <input
            type="search"
            aria-label="Search chase list"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search PO, part, order, supplier…"
            className="w-72 rounded-lg border border-slate-300 px-3.5 py-2 text-base focus:outline-none focus:ring-2 focus:ring-blue-700"
          />

          <button
            type="button"
            onClick={() => downloadCsv(`chase_list_${asOf}.csv`, buildChaseCsv(filtered))}
            disabled={filtered.length === 0}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-base font-medium text-slate-800 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            Download CSV
          </button>
        </div>
      </div>

      <Card>
        <div tabIndex={0} className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-sm text-slate-600">
                <th className="py-2.5 pr-3 font-semibold">#</th>
                <th className="py-2.5 pr-4 font-semibold">Action</th>
                <th className="py-2.5 pr-4 font-semibold">Owner</th>
                <th className="py-2.5 pr-4 font-semibold text-right">Gains if done (₹)</th>
                <th className="py-2.5 pr-4 font-semibold">Needed by</th>
                <th className="py-2.5 pr-4 font-semibold">Orders affected</th>
                <th className="py-2.5 font-semibold text-right">What if</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => {
                const isHighlighted = Boolean(highlightEvent && row.event === highlightEvent);
                const typeLabel = formatSupplyType(row.kind, row.po_approved);
                const canTry = row.kind === "po" || row.kind === "balance" || row.kind === "qc";
                const tone =
                  row.kind === "no_po" || row.kind === "bom_pending"
                    ? "red"
                    : row.po_approved === false || row.kind === "qc" || row.kind === "balance"
                      ? "amber"
                      : "green";

                return (
                  <tr
                    key={row.event}
                    data-highlighted={isHighlighted ? "true" : undefined}
                    className={`border-b border-slate-100 align-top ${
                      isHighlighted ? "bg-blue-50 ring-1 ring-inset ring-blue-700" : "hover:bg-slate-50"
                    }`}
                  >
                    <td className="py-3 pr-3 font-semibold text-slate-600 tabular-nums">
                      {row.rank}
                    </td>
                    <td className="py-3 pr-4">
                      <div className="font-medium text-slate-900">
                        {row.po_id ? (
                          <Link
                            to={buildHref(`/pos/${row.po_id}`)}
                            className="text-blue-700 hover:underline font-semibold"
                          >
                            {row.action}
                          </Link>
                        ) : (
                          row.action
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <StatusChip tone={tone} label={typeLabel} />
                        {row.vendor && (
                          <Link
                            to={buildHref(`/vendors/${row.vendor.id}`)}
                            className="text-sm text-blue-700 hover:underline"
                          >
                            {row.vendor.name}
                          </Link>
                        )}
                      </div>
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <div className="font-medium text-slate-900">{row.owner.name}</div>
                      <div className="text-sm text-slate-600">{row.owner.role}</div>
                    </td>
                    <td
                      title={formatFullRupees(row.value_gain)}
                      className="py-3 pr-4 text-right font-semibold text-[#15803d] tabular-nums whitespace-nowrap"
                    >
                      {formatSignedMoney(row.value_gain)}
                    </td>
                    <td className="py-3 pr-4 text-slate-700 whitespace-nowrap">
                      {formatShortDate(row.needed_by)}
                    </td>
                    <td className="py-3 pr-4">
                      <div className="flex flex-wrap gap-1.5">
                        {row.orders_affected.map((ord) => (
                          <Link
                            key={`${ord.so_id}-${ord.fg_code}`}
                            to={buildHref(`/orders/${ord.so_id}/products/${ord.fg_code}`)}
                            className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-sm text-blue-700 hover:underline whitespace-nowrap"
                          >
                            {ord.so_id} · {ord.fg_code}
                          </Link>
                        ))}
                      </div>
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      {canTry ? (
                        <button
                          type="button"
                          onClick={() =>
                            navigate(
                              buildHref("/whatif", {
                                add: row.event,
                                date: tomorrowIso(asOf),
                              }),
                            )
                          }
                          className="rounded-lg bg-blue-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-800 cursor-pointer"
                        >
                          Try it
                        </button>
                      ) : (
                        <span className="text-sm text-slate-500">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-600">
                    No actions match the selected filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-sm text-slate-600 border-t border-slate-100 pt-3">
          Gains: how much plan value becomes likely if this one thing is done and nothing else changes.
        </p>
      </Card>
    </div>
  );
}
