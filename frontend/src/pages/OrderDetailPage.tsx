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
import {
  formatDateWithYear,
  formatMonthFull,
  formatPieces,
  formatShare,
  summarizeDayFlags,
} from "../format";

export function OrderDetailPage() {
  const { so = "" } = useParams();
  const { asOf, month, buildHref } = useScope();

  const query = useQuery({
    queryKey: ["order", so, asOf, month],
    queryFn: () => api.order(so, asOf, month),
    enabled: Boolean(so),
  });

  if (query.isLoading) return <CalculatingSkeleton />;
  if (query.error) return <ErrorBanner message={(query.error as Error).message} />;
  const data = query.data;
  if (!data) return null;

  const { header } = data;

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: formatMonthFull(month), to: buildHref("/") },
          { label: "Orders", to: buildHref("/orders") },
          { label: header.so_id },
        ]}
      />

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-[40px] leading-tight font-bold text-slate-900">
                {header.so_id} · {header.customer_name}
              </h1>
              {header.due_before_created && (
                <StatusChip tone="amber" label="Due date before order creation" />
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-6 text-base text-slate-700">
              <span>
                Due <strong className="text-slate-900">{formatDateWithYear(header.due_date)}</strong>
              </span>
              <span>
                Order value <MoneyText value={header.order_value} className="font-semibold text-slate-900" />
              </span>
              <span>
                Status <strong className="text-slate-900 capitalize">{header.status}</strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-6">
            <div>
              <div className="text-sm text-slate-600">Likely to be built</div>
              <div className="text-3xl font-bold text-slate-900 tabular-nums">
                {formatShare(data.readiness)}
              </div>
            </div>
            <div>
              <div className="text-sm text-slate-600">Planned this month</div>
              <div className="text-3xl font-bold text-slate-900">
                <MoneyText value={data.planned_value} />
              </div>
            </div>
            <div>
              <div className="text-sm text-slate-600">At risk</div>
              <div className="text-3xl font-bold text-[#b91c1c]">
                <MoneyText value={data.value_at_risk} />
              </div>
            </div>
          </div>
        </div>
      </Card>

      <Card title={`Products in ${formatMonthFull(month)}`}>
        {data.products.length === 0 ? (
          <p className="text-slate-600">No active lines for this order in {formatMonthFull(month)}.</p>
        ) : (
          <div tabIndex={0} className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-sm text-slate-600">
                  <th className="py-2.5 pr-4 font-semibold">Product</th>
                  <th className="py-2.5 pr-4 font-semibold text-right">Planned</th>
                  <th className="py-2.5 pr-4 font-semibold text-right">Built</th>
                  <th className="py-2.5 pr-4 font-semibold text-right">Likely value</th>
                  <th className="py-2.5 pr-4 font-semibold text-right">Likely</th>
                  <th className="py-2.5 pr-4 font-semibold text-right">At risk</th>
                  <th className="py-2.5 font-semibold">Day status</th>
                </tr>
              </thead>
              <tbody>
                {data.products.map((p) => {
                  const summary = summarizeDayFlags(p.day_flags);
                  return (
                    <tr key={p.fg_code} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="py-3 pr-4">
                        <Link
                          to={buildHref(`/orders/${header.so_id}/products/${p.fg_code}`)}
                          className="text-blue-700 hover:underline font-semibold"
                        >
                          {p.fg_name}
                        </Link>
                        <span className="ml-2 text-sm text-slate-500">{p.fg_code}</span>
                        {p.price_missing && (
                          <span className="ml-2">
                            <StatusChip tone="amber" label="Estimated price" />
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-right tabular-nums whitespace-nowrap">
                        {formatPieces(p.planned_qty)}
                      </td>
                      <td className="py-3 pr-4 text-right tabular-nums whitespace-nowrap">
                        {formatPieces(p.built_qty)}
                      </td>
                      <td className="py-3 pr-4 text-right text-[#15803d] font-medium whitespace-nowrap">
                        <MoneyText value={p.expected_value} />
                      </td>
                      <td className="py-3 pr-4 text-right font-semibold tabular-nums whitespace-nowrap">
                        {formatShare(p.readiness)}
                      </td>
                      <td className="py-3 pr-4 text-right font-semibold text-[#b91c1c] whitespace-nowrap">
                        <MoneyText value={p.value_at_risk} />
                      </td>
                      <td className="py-3">
                        <StatusChip tone={summary.tone} label={summary.label} title={summary.tooltip} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
