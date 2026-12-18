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
import { formatMonthFull, formatPieces, formatShare, formatShortDate } from "../format";

export function PoDetailPage() {
  const { po = "" } = useParams();
  const { asOf, month, buildHref } = useScope();

  const query = useQuery({
    queryKey: ["po", po, asOf, month],
    queryFn: () => api.po(po, asOf, month),
    enabled: Boolean(po),
  });

  const data = query.data;
  const vendorId = data?.header.vendor.vendor_id ?? "";
  const vendorQuery = useQuery({
    queryKey: ["vendor", vendorId, asOf, month],
    queryFn: () => api.vendor(vendorId, asOf, month),
    enabled: Boolean(vendorId),
  });

  if (query.isLoading) return <CalculatingSkeleton />;
  if (query.error) return <ErrorBanner message={(query.error as Error).message} />;
  if (!data) return null;

  const { header } = data;
  const vendor = header.vendor;
  const vendorStats = vendorQuery.data;
  const medProm = vendor.median_promised_lead_days;
  const medAct = vendor.median_actual_lead_days;
  const promisedTip =
    medProm !== null && medProm !== undefined && medAct !== null && medAct !== undefined
      ? `This supplier promises ${Math.round(medProm)} ${Math.round(medProm) === 1 ? "day" : "days"} on average but actually delivers in ${Math.round(medAct)} ${Math.round(medAct) === 1 ? "day" : "days"}.`
      : "Supplier promised dates are frequently delayed.";

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: formatMonthFull(month), to: buildHref("/") },
          { label: header.po_id },
        ]}
      />

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-[40px] leading-tight font-bold text-slate-900">{header.po_id}</h1>
              {header.approved ? (
                <StatusChip tone="green" label={`Approved ${formatShortDate(header.approved_at)}`} />
              ) : (
                <StatusChip tone="amber" label="Not approved" />
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-6 text-base text-slate-700">
              <span>
                Supplier:{" "}
                <Link
                  to={buildHref(`/vendors/${vendor.vendor_id}`)}
                  className="text-blue-700 hover:underline font-semibold"
                >
                  {vendor.name}
                </Link>{" "}
                ({vendor.lane})
              </span>
              {vendorStats && (
                <span>
                  {vendorStats.open_pos.length} open{" "}
                  {vendorStats.open_pos.length === 1 ? "PO" : "POs"} ({vendorStats.po_lines} PO{" "}
                  {vendorStats.po_lines === 1 ? "line" : "lines"}) · Delivers in{" "}
                  <strong className="text-slate-900">
                    {vendorStats.median_actual_lead_days !== null
                      ? `${Math.round(vendorStats.median_actual_lead_days)} ${Math.round(vendorStats.median_actual_lead_days) === 1 ? "day" : "days"}`
                      : "—"}
                  </strong>{" "}
                  (promises{" "}
                  {vendorStats.median_promised_lead_days !== null
                    ? `${Math.round(vendorStats.median_promised_lead_days)} ${Math.round(vendorStats.median_promised_lead_days) === 1 ? "day" : "days"}`
                    : "—"}
                  )
                </span>
              )}
              <span>
                Buyer: <strong className="text-slate-900">{header.buyer_name}</strong>
              </span>
              <span>
                Raised: <strong className="text-slate-900">{formatShortDate(header.created_at)}</strong>
              </span>
              <span>
                Age: <strong className="text-slate-900">{header.age_days} days</strong>
              </span>
            </div>
          </div>

          <div className="text-right">
            <div className="text-sm text-slate-600">For order</div>
            <Link
              to={buildHref(`/orders/${header.so_id}`)}
              className="text-xl font-semibold text-blue-700 hover:underline"
            >
              {header.so_id}
            </Link>
          </div>
        </div>
      </Card>

      <Card title="PO lines">
        <div tabIndex={0} className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-sm text-slate-600">
                <th className="py-2.5 pr-4 font-semibold">Part</th>
                <th className="py-2.5 pr-4 font-semibold text-right">Ordered</th>
                <th className="py-2.5 pr-4 font-semibold text-right">Received so far</th>
                <th className="py-2.5 pr-4 font-semibold">
                  <span title={promisedTip} className="underline decoration-dotted cursor-help">
                    Supplier promised (often late)
                  </span>
                </th>
                <th className="py-2.5 font-semibold text-right">Chance this month</th>
              </tr>
            </thead>
            <tbody>
              {data.lines.map((line) => (
                <tr key={line.po_line_id} className="border-b border-slate-100">
                  <td className="py-3 pr-4">
                    <div className="font-medium text-slate-900">{line.rm_name}</div>
                    <div className="text-sm text-slate-500">{line.rm_code}</div>
                  </td>
                  <td className="py-3 pr-4 text-right tabular-nums">{formatPieces(line.qty)}</td>
                  <td className="py-3 pr-4 text-right tabular-nums">{formatPieces(line.received)}</td>
                  <td className="py-3 pr-4 text-slate-700" title={promisedTip}>
                    {formatShortDate(line.promised_date)}
                  </td>
                  <td className="py-3 text-right font-semibold tabular-nums">
                    {formatShare(line.p_arrive_by_month_end)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card title="Receipts and quality checks">
          {data.receipts.length === 0 ? (
            <p className="text-slate-600">No deliveries booked yet as of {formatShortDate(asOf)}.</p>
          ) : (
            <div tabIndex={0} className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-sm text-slate-600">
                    <th className="py-2 pr-3 font-semibold">Receipt</th>
                    <th className="py-2 pr-3 font-semibold">Arrived</th>
                    <th className="py-2 pr-3 font-semibold text-right">Qty</th>
                    <th className="py-2 font-semibold">Quality check</th>
                  </tr>
                </thead>
                <tbody>
                  {data.receipts.map((rc) => (
                    <tr key={rc.receipt_id} className="border-b border-slate-100">
                      <td className="py-2.5 pr-3 font-medium text-slate-900">{rc.receipt_id}</td>
                      <td className="py-2.5 pr-3 text-slate-700">{formatShortDate(rc.grn_date)}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{formatPieces(rc.qty)}</td>
                      <td className="py-2.5">
                        {rc.qc_status === "in_qc" ? (
                          <StatusChip tone="amber" label="In quality check" />
                        ) : (
                          <span className="text-sm text-slate-700">
                            Passed {formatPieces(rc.qty_passed ?? 0)} on{" "}
                            {formatShortDate(rc.checked_at)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Orders waiting for this PO">
          {data.depends.length === 0 ? (
            <p className="text-slate-600">No active lines in {formatMonthFull(month)} depend on this PO.</p>
          ) : (
            <div tabIndex={0} className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-sm text-slate-600">
                    <th className="py-2 pr-3 font-semibold">Order &amp; product</th>
                    <th className="py-2 pr-3 font-semibold text-right">Units at stake</th>
                    <th className="py-2 font-semibold text-right">Value at stake</th>
                  </tr>
                </thead>
                <tbody>
                  {data.depends.map((dep) => (
                    <tr key={`${dep.so_id}-${dep.fg_code}`} className="border-b border-slate-100">
                      <td className="py-2.5 pr-3">
                        <Link
                          to={buildHref(`/orders/${dep.so_id}/products/${dep.fg_code}`)}
                          className="text-blue-700 hover:underline font-medium"
                        >
                          {dep.so_id} · {dep.fg_name}
                        </Link>
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">
                        {formatPieces(dep.units_at_stake)}
                      </td>
                      <td className="py-2.5 text-right font-semibold text-[#b91c1c]">
                        <MoneyText value={dep.value_at_stake} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
