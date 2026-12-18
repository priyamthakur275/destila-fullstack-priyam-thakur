import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { api } from "../api";
import { useScope } from "../scope";
import {
  Breadcrumbs,
  CalculatingSkeleton,
  Card,
  ErrorBanner,
  StatusChip,
} from "../components/Status";
import { formatMonthFull, formatShare } from "../format";

export function VendorDetailPage() {
  const { vendor = "" } = useParams();
  const { asOf, month, buildHref } = useScope();

  const query = useQuery({
    queryKey: ["vendor", vendor, asOf, month],
    queryFn: () => api.vendor(vendor, asOf, month),
    enabled: Boolean(vendor),
  });

  if (query.isLoading) return <CalculatingSkeleton />;
  if (query.error) return <ErrorBanner message={(query.error as Error).message} />;
  const data = query.data;
  if (!data) return null;

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: formatMonthFull(month), to: buildHref("/") },
          { label: data.name },
        ]}
      />

      <div>
        <h1 className="text-[40px] leading-tight font-bold text-slate-900">{data.name}</h1>
        <p className="text-base text-slate-600 mt-1">
          {data.vendor_id} · {data.country} · {data.lane}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <div className="text-sm font-semibold text-slate-600">Delivers in</div>
          <div className="mt-2 text-[40px] leading-tight font-bold text-slate-900 tabular-nums">
            {data.median_actual_lead_days !== null
              ? `${Math.round(data.median_actual_lead_days)} ${Math.round(data.median_actual_lead_days) === 1 ? "day" : "days"}`
              : "—"}
          </div>
          <div className="mt-1 text-sm text-slate-600">Median actual lead time</div>
        </Card>

        <Card>
          <div className="text-sm font-semibold text-slate-600">Promises</div>
          <div className="mt-2 text-[40px] leading-tight font-bold text-slate-900 tabular-nums">
            {data.median_promised_lead_days !== null
              ? `${Math.round(data.median_promised_lead_days)} ${Math.round(data.median_promised_lead_days) === 1 ? "day" : "days"}`
              : "—"}
          </div>
          <div className="mt-1 text-sm text-slate-600">Median promised lead time</div>
        </Card>

        <Card>
          <div className="text-sm font-semibold text-slate-600">Passes QC</div>
          <div className="mt-2 text-[40px] leading-tight font-bold text-[#15803d] tabular-nums">
            {formatShare(data.qc_yield)}
          </div>
          <div className="mt-1 text-sm text-slate-600">
            {formatShare(data.pct_received)} of ordered qty received
          </div>
        </Card>

        <Card>
          <div className="text-sm font-semibold text-slate-600">Open POs</div>
          <div className="mt-2 text-[40px] leading-tight font-bold text-slate-900 tabular-nums">
            {data.open_pos.length}
          </div>
          <div className="mt-1 text-sm text-slate-600">
            Out of {data.po_lines} PO {data.po_lines === 1 ? "line" : "lines"}
          </div>
        </Card>
      </div>

      <Card title="Open purchase orders">
        {data.open_pos.length === 0 ? (
          <p className="text-slate-600">No open purchase orders for this supplier.</p>
        ) : (
          <div tabIndex={0} className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-sm text-slate-600">
                  <th className="py-2.5 pr-4 font-semibold">PO</th>
                  <th className="py-2.5 pr-4 font-semibold">Order</th>
                  <th className="py-2.5 pr-4 font-semibold">Status</th>
                  <th className="py-2.5 pr-4 font-semibold text-right">Age</th>
                  <th className="py-2.5 font-semibold text-right">Chance this month</th>
                </tr>
              </thead>
              <tbody>
                {data.open_pos.map((po) => (
                  <tr key={po.po_id} className="border-b border-slate-100">
                    <td className="py-3 pr-4">
                      <Link
                        to={buildHref(`/pos/${po.po_id}`)}
                        className="text-blue-700 hover:underline font-semibold"
                      >
                        {po.po_id}
                      </Link>
                    </td>
                    <td className="py-3 pr-4">
                      <Link
                        to={buildHref(`/orders/${po.so_id}`)}
                        className="text-blue-700 hover:underline"
                      >
                        {po.so_id}
                      </Link>
                    </td>
                    <td className="py-3 pr-4">
                      {po.approved ? (
                        <StatusChip tone="green" label="With supplier" />
                      ) : (
                        <StatusChip tone="amber" label="Waiting for approval" />
                      )}
                    </td>
                    <td className="py-3 pr-4 text-right tabular-nums">{po.age_days} days</td>
                    <td className="py-3 text-right font-semibold tabular-nums">
                      {formatShare(po.p)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
