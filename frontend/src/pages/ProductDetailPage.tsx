import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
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
import { dayFlagTone, partStatusTone } from "../tones";
import {
  formatFullRupees,
  formatMonthFull,
  formatPieces,
  formatShare,
  formatShortDate,
  formatSignedMoney,
  formatSupplyType,
  tomorrowIso,
} from "../format";

export function ProductDetailPage() {
  const { so = "", fg = "" } = useParams();
  const { asOf, month, buildHref } = useScope();
  const navigate = useNavigate();
  const [showCommon, setShowCommon] = useState(false);

  const query = useQuery({
    queryKey: ["product", so, fg, asOf, month],
    queryFn: () => api.product(so, fg, asOf, month),
    enabled: Boolean(so && fg),
  });

  if (query.isLoading) return <CalculatingSkeleton />;
  if (query.error) return <ErrorBanner message={(query.error as Error).message} />;
  const data = query.data;
  if (!data) return null;

  const nonCommonParts = data.parts.filter((p) => !p.pooled);
  const commonParts = data.parts.filter((p) => p.pooled);

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: formatMonthFull(month), to: buildHref("/") },
          { label: data.so_id, to: buildHref(`/orders/${data.so_id}`) },
          { label: data.fg_name },
          { label: "Parts" },
        ]}
      />

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-[40px] leading-tight font-bold text-slate-900">
                {data.fg_name}
              </h1>
              {data.bom_status === "pending" && (
                <StatusChip tone="red" label="Design not approved" />
              )}
              {data.price_missing && (
                <StatusChip tone="amber" label="Estimated price" />
              )}
            </div>
            <p className="mt-1 text-base text-slate-600">
              {data.customer_name} · {data.so_id} · {data.fg_code}
            </p>
            <div className="mt-3 text-xl font-semibold text-slate-900">
              Likely {formatShare(data.readiness)} ·{" "}
              <span className="text-[#b91c1c]">
                At risk <MoneyText value={data.value_at_risk} />
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 items-center">
            {data.lines.map((line) => (
              <Link
                key={line.plan_line_id}
                to={buildHref(`/day/${line.build_date}`)}
                className="rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50 flex items-center gap-2.5"
              >
                <span className="font-medium text-blue-700 hover:underline">
                  {formatShortDate(line.build_date)}
                </span>
                <span className="text-sm text-slate-700 tabular-nums">
                  {formatPieces(line.planned_qty)}
                </span>
                <StatusChip tone={dayFlagTone(line.day_flag)} label={line.day_flag} />
              </Link>
            ))}
          </div>
        </div>
      </Card>

      <Card title="Parts needed">
        <div tabIndex={0} className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-sm text-slate-600">
                <th className="py-2.5 pr-4 font-semibold">Part</th>
                <th className="py-2.5 pr-4 font-semibold text-right">Needed</th>
                <th className="py-2.5 pr-4 font-semibold text-right">In stores</th>
                <th className="py-2.5 pr-4 font-semibold">Status</th>
                <th className="py-2.5 font-semibold">On the way</th>
              </tr>
            </thead>
            <tbody>
              {nonCommonParts.map((part) => (
                <tr key={part.rm_code} className="border-b border-slate-100 align-top">
                  <td className="py-3 pr-4">
                    <div className="font-medium text-slate-900">{part.rm_name}</div>
                    <div className="text-sm text-slate-500">
                      {part.rm_code} · {part.qty_per_fg} per unit
                    </div>
                  </td>
                  <td className="py-3 pr-4 text-right tabular-nums whitespace-nowrap">
                    {formatPieces(part.need_total)}
                  </td>
                  <td className="py-3 pr-4 text-right tabular-nums whitespace-nowrap">
                    {formatPieces(part.free_at_start)}
                  </td>
                  <td className="py-3 pr-4 whitespace-nowrap">
                    <StatusChip tone={partStatusTone(part.status)} label={part.status} />
                  </td>
                  <td className="py-3">
                    {part.lots.length === 0 ? (
                      <span className="text-slate-500 text-sm">—</span>
                    ) : (
                      <ul className="space-y-1.5">
                        {part.lots.map((sup) => {
                          const label = formatSupplyType(sup.kind, sup.po_approved);
                          const probTxt =
                            sup.p !== null
                              ? ` — Chance it arrives this month: ${formatShare(sup.p)}`
                              : " — Reserve supply";
                          return (
                            <li key={sup.ref} className="text-sm">
                              {sup.po_id ? (
                                <Link
                                  to={buildHref(`/pos/${sup.po_id}`)}
                                  className="text-blue-700 hover:underline font-medium"
                                >
                                  {sup.po_id}
                                </Link>
                              ) : (
                                <span className="font-medium text-slate-900">{sup.ref}</span>
                              )}
                              <span className="text-slate-800">
                                {" "}— {label}
                                {probTxt}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </td>
                </tr>
              ))}

              {commonParts.length > 0 && (
                <tr className="border-b border-slate-100 bg-slate-50/70">
                  <td colSpan={5} className="py-3 px-2">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <StatusChip
                          tone="green"
                          label={`${commonParts.length} common ${commonParts.length === 1 ? "part" : "parts"} — enough in stores`}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowCommon((v) => !v)}
                        className="text-sm font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        {showCommon ? "Hide common parts" : "Show common parts"}
                      </button>
                    </div>
                  </td>
                </tr>
              )}

              {showCommon &&
                commonParts.map((part) => (
                  <tr key={part.rm_code} className="border-b border-slate-100 bg-slate-50/40">
                    <td className="py-2.5 pr-4">
                      <div className="font-medium text-slate-900">{part.rm_name}</div>
                      <div className="text-sm text-slate-500">{part.rm_code}</div>
                    </td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">
                      {formatPieces(part.need_total)}
                    </td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">
                      {formatPieces(part.free_at_start)}
                    </td>
                    <td className="py-2.5 pr-4">
                      <StatusChip tone="green" label={part.status} />
                    </td>
                    <td className="py-2.5 text-sm text-slate-600">Common stock</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card
        title="What would fix this"
        subtitle="Try a delivery date so it arrives before month end to unlock units for this product"
      >
        {data.blocking.length === 0 ? (
          <p className="text-slate-600">No open blocking actions for this product.</p>
        ) : (
          <div tabIndex={0} className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-sm text-slate-600">
                  <th className="py-2.5 pr-4 font-semibold">Action</th>
                  <th className="py-2.5 pr-4 font-semibold">Owner</th>
                  <th className="py-2.5 pr-4 font-semibold text-right">Gains if done</th>
                  <th className="py-2.5 font-semibold text-right">Test</th>
                </tr>
              </thead>
              <tbody>
                {data.blocking.map((row) => {
                  const canTry = row.kind === "po" || row.kind === "balance" || row.kind === "qc";
                  return (
                    <tr key={row.event} className="border-b border-slate-100">
                      <td className="py-3 pr-4 font-medium text-slate-900">{row.action}</td>
                      <td className="py-3 pr-4 text-slate-700 whitespace-nowrap">
                        {row.owner.name} ({row.owner.role})
                      </td>
                      <td
                        title={formatFullRupees(row.value_gain)}
                        className="py-3 pr-4 text-right font-semibold text-[#15803d] tabular-nums whitespace-nowrap"
                      >
                        {formatSignedMoney(row.value_gain)}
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
                          <span className="text-sm text-slate-500">Needs PO / design</span>
                        )}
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
