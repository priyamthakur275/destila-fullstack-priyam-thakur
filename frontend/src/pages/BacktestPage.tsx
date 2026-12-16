import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api";
import { useScope } from "../components/Layout";
import { Breadcrumbs, CalculatingSkeleton, Card, ErrorBanner } from "../components/Status";
import historyRows from "../content/backtest_history.json";
import { formatPieces, formatShare } from "../format";

export function BacktestPage() {
  const { buildHref } = useScope();
  const [showAllProducts, setShowAllProducts] = useState(false);

  const novQuery = useQuery({
    queryKey: ["backtest", "2026-11-01", "2026-11"],
    queryFn: () => api.backtest("2026-11-01", "2026-11"),
  });

  const decQuery = useQuery({
    queryKey: ["backtest", "2026-12-01", "2026-12", "2026-12-14"],
    queryFn: () =>
      api.backtest("2026-12-01", "2026-12", {
        plan_until: "2026-12-14",
        horizon_end: "2026-12-14",
      }),
  });

  if (novQuery.isLoading || decQuery.isLoading) return <CalculatingSkeleton />;
  if (novQuery.error) return <ErrorBanner message={(novQuery.error as Error).message} />;
  if (decQuery.error) return <ErrorBanner message={(decQuery.error as Error).message} />;

  const nov = novQuery.data;
  const dec = decQuery.data;
  if (!nov || !dec) return null;

  const calData = nov.calibration.map((b) => ({
    bucket: b.bucket,
    count: b.pairs,
    predicted: b.predicted_mean !== null ? Math.round(b.predicted_mean * 100) : 0,
    actual: b.actual_mean !== null ? Math.round(b.actual_mean * 100) : 0,
  }));

  const v4MissPts = Math.round(nov.summary.mae_pair * 100);
  const historyWithLiveV4 = historyRows.map((r) =>
    r.version === "v4" ? { ...r, avg_miss: `±${v4MissPts} pts` } : r,
  );

  return (
    <div className="space-y-6">
      <Breadcrumbs items={[{ label: "Back-test" }]} />

      <Card>
        <h1 className="text-[40px] leading-tight font-bold text-slate-900">
          On 1 Nov we said {formatShare(nov.summary.pred_qty)} of November&apos;s plan would be built.{" "}
          <span className="text-[#15803d]">{formatShare(nov.summary.act_qty)} was built.</span>
        </h1>
        <p className="mt-3 text-xl text-slate-700">
          On 1 Dec we said {formatShare(dec.summary.pred_qty)} of the plan up to 14 Dec would be built.{" "}
          <strong className="text-slate-900">{formatShare(dec.summary.act_qty)} was.</strong>
        </p>
        <p className="mt-2 text-base text-slate-600">
          Tested using only POs, approvals, receipts, quality checks, and stock snapshots dated strictly before each cutoff date.
        </p>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card
          title="Calibration by readiness band (1 Nov check)"
          subtitle="Grouped comparison of what the score predicted vs what the factory built"
          className="lg:col-span-7"
        >
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={calData} margin={{ top: 24, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="bucket" tick={{ fill: "#334155", fontSize: 14 }} />
                <YAxis unit="%" domain={[0, 110]} tick={{ fill: "#334155", fontSize: 14 }} />
                <Tooltip formatter={(val) => `${val}%`} />
                <Legend wrapperStyle={{ fontSize: "14px" }} />
                <Bar dataKey="predicted" name="We said" fill="#1d4ed8" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                  <LabelList
                    dataKey="predicted"
                    position="top"
                    formatter={(v: unknown) => `${v}%`}
                    fill="#1e3a8a"
                    fontSize={14}
                  />
                </Bar>
                <Bar dataKey="actual" name="Actually built" fill="#15803d" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                  <LabelList
                    dataKey="actual"
                    position="top"
                    formatter={(v: unknown) => `${v}%`}
                    fill="#14532d"
                    fontSize={14}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-3 grid grid-cols-6 gap-2 text-center text-sm text-slate-600">
            {calData.map((b) => (
              <div key={b.bucket} className="rounded bg-slate-50 py-1.5 px-1">
                <div className="font-medium text-slate-900">{b.bucket}</div>
                <div>Number of products: {b.count}</div>
              </div>
            ))}
          </div>
        </Card>

        <Card
          title="How the score got better"
          subtitle="From our back-test runs"
          className="lg:col-span-5"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-sm text-slate-600">
                  <th className="py-2 pr-3 font-semibold">Version</th>
                  <th className="py-2 pr-3 font-semibold">Change</th>
                  <th className="py-2 pr-3 font-semibold text-right">Nov predicted</th>
                  <th className="py-2 pr-3 font-semibold text-right">Actual</th>
                  <th className="py-2 font-semibold text-right">Average miss per product</th>
                </tr>
              </thead>
              <tbody>
                {historyWithLiveV4.map((row) => (
                  <tr
                    key={row.version}
                    className={`border-b border-slate-100 ${row.version === "v4" ? "bg-[#f0fdf4]/60 font-semibold" : ""}`}
                  >
                    <td className="py-2.5 pr-3 whitespace-nowrap">{row.version}</td>
                    <td className="py-2.5 pr-3 text-slate-700">{row.change}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{row.nov_predicted}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{row.nov_actual}</td>
                    <td className="py-2.5 text-right tabular-nums whitespace-nowrap">{row.avg_miss}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <Card
        title="Product-by-product check (November)"
        right={
          <button
            type="button"
            onClick={() => setShowAllProducts((v) => !v)}
            className="text-sm font-semibold text-blue-700 hover:underline cursor-pointer"
          >
            {showAllProducts
              ? "Hide product comparison"
              : `Show all ${nov.pairs.length} order products`}
          </button>
        }
      >
        {showAllProducts ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-sm text-slate-600">
                  <th className="py-2.5 pr-4 font-semibold">Order</th>
                  <th className="py-2.5 pr-4 font-semibold">Product</th>
                  <th className="py-2.5 pr-4 font-semibold text-right">Planned</th>
                  <th className="py-2.5 pr-4 font-semibold text-right">We said</th>
                  <th className="py-2.5 font-semibold text-right">Actually built</th>
                </tr>
              </thead>
              <tbody>
                {nov.pairs.map((row) => (
                  <tr key={`${row.so_id}-${row.fg_code}`} className="border-b border-slate-100">
                    <td className="py-2.5 pr-4">
                      <Link
                        to={buildHref(`/orders/${row.so_id}`, {
                          month: "2026-11",
                          as_of: "2026-11-01",
                        })}
                        className="text-blue-700 hover:underline font-medium"
                      >
                        {row.so_id}
                      </Link>
                    </td>
                    <td className="py-2.5 pr-4">
                      <Link
                        to={buildHref(`/orders/${row.so_id}/products/${row.fg_code}`, {
                          month: "2026-11",
                          as_of: "2026-11-01",
                        })}
                        className="text-blue-700 hover:underline"
                      >
                        {row.fg_name}
                      </Link>
                    </td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">
                      {formatPieces(row.planned)}
                    </td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">
                      {formatPieces(row.predicted)} ({formatShare(row.planned > 0 ? row.predicted / row.planned : 0)})
                    </td>
                    <td className="py-2.5 text-right font-semibold tabular-nums">
                      {formatPieces(row.actual)} ({formatShare(row.planned > 0 ? row.actual / row.planned : 0)})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-base text-slate-600">
            Click &ldquo;Show all {nov.pairs.length} order products&rdquo; to inspect every November order line item.
          </p>
        )}
      </Card>
    </div>
  );
}
