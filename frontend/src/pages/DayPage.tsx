import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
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
import { dayFlagTone } from "../tones";
import { formatMonthFull, formatPieces, formatShare, formatShortDate } from "../format";

export function DayPage() {
  const { date = "" } = useParams();
  const { asOf, month, buildHref } = useScope();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const query = useQuery({
    queryKey: ["day", date, asOf, month],
    queryFn: () => api.day(date, asOf, month),
    enabled: Boolean(date),
  });

  if (query.isLoading) return <CalculatingSkeleton />;
  if (query.error) return <ErrorBanner message={(query.error as Error).message} />;
  const data = query.data;
  if (!data) return null;

  const toggle = (soId: string) => {
    setExpanded((prev) => ({ ...prev, [soId]: !(prev[soId] ?? true) }));
  };

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: formatMonthFull(month), to: buildHref("/") },
          { label: formatShortDate(date) },
        ]}
      />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[40px] leading-tight font-bold text-slate-900">
            {formatShortDate(data.date)}
          </h1>
          <p className="text-base text-slate-600 mt-1">
            {data.orders.length} orders planned for this day
          </p>
        </div>
        <div className="flex flex-wrap gap-6 text-base">
          <div>
            <div className="text-sm text-slate-600">Likely to be built</div>
            <div className="text-2xl font-bold text-slate-900 tabular-nums">
              {formatShare(data.readiness)}
            </div>
          </div>
          <div>
            <div className="text-sm text-slate-600">Planned value</div>
            <div className="text-2xl font-bold text-slate-900">
              <MoneyText value={data.planned_value} />
            </div>
          </div>
          <div>
            <div className="text-sm text-slate-600">Likely value</div>
            <div className="text-2xl font-bold text-[#15803d]">
              <MoneyText value={data.expected_value} />
            </div>
          </div>
          <div>
            <div className="text-sm text-slate-600">At risk</div>
            <div className="text-2xl font-bold text-[#b91c1c]">
              <MoneyText value={data.value_at_risk} />
            </div>
          </div>
        </div>
      </div>

      <Card title="Orders planned on this day">
        <div className="divide-y divide-slate-200">
          {data.orders.map((ord) => {
            const isOpen = expanded[ord.so_id] ?? true;
            return (
              <div key={ord.so_id} className="py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3 font-semibold text-slate-900">
                    <button
                      type="button"
                      onClick={() => toggle(ord.so_id)}
                      aria-expanded={isOpen}
                      className="flex items-center gap-3 text-left font-semibold text-slate-900 cursor-pointer"
                    >
                      <span className="inline-block w-5 text-slate-500">{isOpen ? "▾" : "▸"}</span>
                      <span>{ord.customer_name}</span>
                    </button>
                    <Link
                      to={buildHref(`/orders/${ord.so_id}`)}
                      className="text-blue-700 hover:underline font-semibold"
                    >
                      {ord.so_id}
                    </Link>
                  </div>

                  <div className="flex flex-wrap items-center gap-6 text-base">
                    <span className="text-slate-700 tabular-nums">
                      Likely <strong className="text-slate-900">{formatShare(ord.readiness)}</strong>
                    </span>
                    <span
                      className={`font-semibold tabular-nums ${
                        ord.value_at_risk > 0 ? "text-[#b91c1c]" : "text-slate-600"
                      }`}
                    >
                      At risk <MoneyText value={ord.value_at_risk} />
                    </span>
                  </div>
                </div>

                {isOpen && (
                  <div tabIndex={0} className="mt-3 ml-8 overflow-x-auto">
                    <table className="w-full table-fixed text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-sm text-slate-600">
                          <th className="w-[44%] py-2 pr-4 font-semibold">Product</th>
                          <th className="w-[12%] py-2 pr-4 font-semibold text-right">Planned</th>
                          <th className="w-[12%] py-2 pr-4 font-semibold text-right">Built</th>
                          <th className="w-[14%] py-2 pr-4 font-semibold text-right">At risk</th>
                          <th className="w-[18%] py-2 font-semibold">Day status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ord.lines.map((line) => (
                          <tr key={line.plan_line_id} className="border-b border-slate-100 last:border-b-0">
                            <td className="py-2.5 pr-4">
                              <Link
                                to={buildHref(`/orders/${ord.so_id}/products/${line.fg_code}`)}
                                className="text-blue-700 hover:underline font-medium"
                              >
                                {line.fg_name}
                              </Link>
                              <span className="ml-2 text-sm text-slate-500">{line.fg_code}</span>
                            </td>
                            <td className="py-2.5 pr-4 text-right tabular-nums whitespace-nowrap">
                              {formatPieces(line.planned)}
                            </td>
                            <td className="py-2.5 pr-4 text-right tabular-nums whitespace-nowrap">
                              {formatPieces(line.built)}
                            </td>
                            <td
                              className={`py-2.5 pr-4 text-right font-medium whitespace-nowrap ${
                                line.value_at_risk > 0 ? "text-[#b91c1c]" : "text-slate-600"
                              }`}
                            >
                              <MoneyText value={line.value_at_risk} />
                            </td>
                            <td className="py-2.5">
                              <StatusChip tone={dayFlagTone(line.day_flag)} label={line.day_flag} />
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
      </Card>
    </div>
  );
}
