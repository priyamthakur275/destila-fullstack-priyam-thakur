import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useScope } from "../scope";
import {
  Breadcrumbs,
  CalculatingSkeleton,
  Card,
  ErrorBanner,
  MoneyText,
  StatusChip,
} from "../components/Status";
import { formatMonthFull, formatShare, formatShortDate } from "../format";

export function OrdersPage() {
  const { asOf, month, buildHref } = useScope();
  const [search, setSearch] = useState("");

  const query = useQuery({
    queryKey: ["orders", asOf, month],
    queryFn: () => api.orders(asOf, month),
  });

  const filtered = useMemo(() => {
    const rows = query.data?.orders ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.so_id.toLowerCase().includes(q) ||
        r.customer_name.toLowerCase().includes(q) ||
        r.worst_day_flag.toLowerCase().includes(q),
    );
  }, [query.data, search]);

  if (query.isLoading) return <CalculatingSkeleton />;
  if (query.error) return <ErrorBanner message={(query.error as Error).message} />;
  const data = query.data;
  if (!data) return null;

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: formatMonthFull(month), to: buildHref("/") },
          { label: "Orders" },
        ]}
      />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[40px] leading-tight font-bold text-slate-900">
            Orders in {formatMonthFull(month)}
          </h1>
          <p className="text-base text-slate-600 mt-1">
            {data.orders.length} active orders, sorted by value at risk
          </p>
        </div>

        <input
          type="search"
          aria-label="Search orders"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search order or customer…"
          className="w-72 rounded-lg border border-slate-300 px-3.5 py-2 text-base focus:outline-none focus:ring-2 focus:ring-blue-700"
        />
      </div>

      <Card>
        <div tabIndex={0} className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-sm text-slate-600">
                <th className="py-2.5 pr-4 font-semibold">Customer</th>
                <th className="py-2.5 pr-4 font-semibold">Order</th>
                <th className="py-2.5 pr-4 font-semibold">Due</th>
                <th className="py-2.5 pr-4 font-semibold text-right">Planned this month</th>
                <th className="py-2.5 pr-4 font-semibold text-right">Likely value</th>
                <th className="py-2.5 pr-4 font-semibold text-right">Likely</th>
                <th className="py-2.5 pr-4 font-semibold text-right">At risk</th>
                <th className="py-2.5 font-semibold">Day status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((ord) => (
                <tr key={ord.so_id} className="border-b border-slate-100 hover:bg-slate-50">
                  <td className="py-3 pr-4 font-medium text-slate-900">{ord.customer_name}</td>
                  <td className="py-3 pr-4 whitespace-nowrap">
                    <Link
                      to={buildHref(`/orders/${ord.so_id}`)}
                      className="text-blue-700 hover:underline font-semibold"
                    >
                      {ord.so_id}
                    </Link>
                    <span className="ml-2 text-sm text-slate-500">
                      {ord.products} {ord.products === 1 ? "product" : "products"}
                    </span>
                  </td>
                  <td className="py-3 pr-4 text-slate-700 whitespace-nowrap">
                    {formatShortDate(ord.due_date)}
                  </td>
                  <td className="py-3 pr-4 text-right text-slate-900">
                    <MoneyText value={ord.planned_value} />
                  </td>
                  <td className="py-3 pr-4 text-right text-[#15803d] font-medium">
                    <MoneyText value={ord.expected_value} />
                  </td>
                  <td className="py-3 pr-4 text-right font-semibold text-slate-900 tabular-nums">
                    {formatShare(ord.readiness)}
                  </td>
                  <td className="py-3 pr-4 text-right font-semibold text-[#b91c1c]">
                    <MoneyText value={ord.value_at_risk} />
                  </td>
                  <td className="py-3">
                    <StatusChip
                      tone={
                        ord.behind_lines > 0
                          ? "amber"
                          : ord.unlikely_lines > 0
                            ? "red"
                            : ord.at_risk_lines > 0
                              ? "amber"
                              : "green"
                      }
                      label={ord.day_status_summary || ord.worst_day_flag}
                    />
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-slate-600">
                    No matching orders found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
