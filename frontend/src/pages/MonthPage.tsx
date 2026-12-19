import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api";
import { useScope } from "../scope";
import { CalculatingSkeleton, Card, ErrorBanner, MoneyText } from "../components/Status";
import {
  allocatePartsToTotal,
  formatDayAxis,
  formatFullRupees,
  formatLakhsAxis,
  formatMoney,
  formatMonthEndDate,
  formatMonthFull,
  formatPieces,
  formatShare,
  formatShortDate,
  formatSignedMoney,
  summarizeCutoffGaps,
} from "../format";

const REASON_LABELS: Record<string, string> = {
  "Waiting on supply": "Waiting on supply",
  "No PO yet": "No PO yet",
  "BOM not approved": "Design not approved",
};

function MonthBacktestNote({ backtestHref }: { backtestHref: string }) {
  const cutoffsQuery = useQuery({
    queryKey: ["backtest-cutoffs"],
    queryFn: () => api.backtestCutoffs(),
    retry: false,
    staleTime: 5 * 60_000,
  });

  const summary = cutoffsQuery.data ? summarizeCutoffGaps(cutoffsQuery.data.rows) : null;

  return (
    <div className="mt-1 min-h-[76px] sm:min-h-[38px] flex items-start text-sm leading-[19px] text-slate-600">
      {cutoffsQuery.isPending ? (
        <div className="w-full space-y-1.5 py-0.5" aria-hidden="true">
          <div className="h-3.5 w-11/12 rounded bg-slate-100 animate-pulse" />
          <div className="h-3.5 w-2/3 rounded bg-slate-100 animate-pulse" />
        </div>
      ) : summary ? (
        <p className="m-0">
          In {summary.count}{" "}
          <Link to={backtestHref} className="text-blue-700 underline hover:text-blue-800">
            back-tests
          </Link>{" "}
          this score was within {summary.maxAbs} points of what was really built (typically{" "}
          {summary.typical}). Same month, so these are checkpoints, not independent proofs.
        </p>
      ) : null}
    </div>
  );
}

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

export function MonthPage() {
  const { asOf, month, buildHref } = useScope();
  const navigate = useNavigate();
  const isNarrow = useIsNarrowScreen();

  const query = useQuery({
    queryKey: ["month", asOf, month],
    queryFn: () => api.month(asOf, month),
  });

  if (query.isLoading) return <CalculatingSkeleton />;
  if (query.error) return <ErrorBanner message={(query.error as Error).message} />;
  const data = query.data;
  if (!data) return null;

  // Allocate Built so far + Likely still to build to equal Likely value on screen
  const [dispBuilt, dispLikelyRem] = allocatePartsToTotal(
    [data.built_value, data.likely_to_build_value],
    data.expected_value,
  );

  // Allocate reasons to sum exactly to the displayed At risk tile
  const rawReasons = Object.entries(data.lost_by_reason)
    .filter(([, v]) => v > 0.5)
    .map(([key, value]) => ({
      key,
      label: REASON_LABELS[key] ?? key,
      value,
    }))
    .sort((a, b) => b.value - a.value);

  const allocatedReasonValues = allocatePartsToTotal(
    rawReasons.map((r) => r.value),
    data.value_at_risk,
  );

  const reasonRows = rawReasons.map((r, i) => ({
    ...r,
    displayValue: allocatedReasonValues[i] ?? r.value,
    pctOfRisk: data.value_at_risk > 0 ? r.value / data.value_at_risk : 0,
  }));

  const chartData = data.days.map((d) => ({
    build_date: d.build_date,
    label: formatDayAxis(d.build_date),
    built_value: d.built_value,
    likely_to_build_value: Math.max(0, d.likely_to_build_value),
    value_at_risk: Math.max(0, d.value_at_risk),
    planned_value: d.planned_value,
    readiness: d.readiness,
  }));

  const maxDayValue = Math.max(0, ...chartData.map((d) => d.planned_value));
  const yTicks =
    maxDayValue <= 13_000_000
      ? [0, 3_000_000, 6_000_000, 9_000_000, 12_000_000]
      : undefined;

  const top3 = data.top_actions.slice(0, 3);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <Card className="lg:col-span-6 py-2.5 px-5 flex flex-col justify-center">
          <div className="text-sm font-semibold uppercase tracking-wide text-slate-600 mb-0.5">
            Plan readiness
          </div>
          <h1 className="text-[96px] leading-none font-bold tracking-tight text-slate-900 tabular-nums m-0">
            {formatShare(data.readiness)}
          </h1>
          <p className="mt-1 text-lg leading-snug text-slate-800">
            of {formatMonthFull(month)}&apos;s plan value is likely to be built by{" "}
            {formatMonthEndDate(month)}
          </p>
          <p className="mt-0.5 text-base leading-snug text-slate-700">
            <MoneyText value={data.expected_value} className="font-semibold text-slate-900" /> likely ·{" "}
            <MoneyText value={data.value_at_risk} className="font-semibold text-[#b91c1c]" /> at risk · As of{" "}
            {formatShortDate(data.context.as_of)}
          </p>
          <MonthBacktestNote backtestHref={buildHref("/backtest")} />
        </Card>

        <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card className="p-5 flex flex-col justify-between border-[#bbf7d0] bg-[#f0fdf4]/40">
            <div className="text-sm font-semibold text-[#15803d]">Built so far</div>
            <div className="my-2 text-[40px] leading-tight font-bold text-[#15803d] tabular-nums">
              <MoneyText value={dispBuilt} />
            </div>
            <div className="text-sm text-slate-700 tabular-nums">
              {formatPieces(data.built_qty)}
            </div>
          </Card>

          <Card className="p-5 flex flex-col justify-between">
            <div className="text-sm font-semibold text-slate-700">Likely still to build</div>
            <div className="my-2 text-[40px] leading-tight font-bold text-slate-900 tabular-nums">
              <MoneyText value={dispLikelyRem} />
            </div>
            <div className="text-sm text-slate-600 tabular-nums">
              Out of <MoneyText value={data.expected_value} /> likely total
            </div>
          </Card>

          <Card className="p-5 flex flex-col justify-between border-[#fecaca] bg-[#fef2f2]/50">
            <div className="text-sm font-semibold text-[#b91c1c]">At risk</div>
            <div className="my-2 text-[40px] leading-tight font-bold text-[#b91c1c] tabular-nums">
              <MoneyText value={data.value_at_risk} />
            </div>
            <div className="text-sm text-[#b91c1c]">
              Value unlikely this month
            </div>
          </Card>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Card
          title="Why it is at risk"
          subtitle={`Total at risk ${formatMoney(data.value_at_risk)}`}
          className="lg:col-span-5 p-5"
        >
          {reasonRows.length === 0 ? (
            <p className="text-slate-600">No value at risk for this month.</p>
          ) : (
            <div className="space-y-4">
              {reasonRows.map((r) => (
                <div key={r.key}>
                  <div className="flex items-baseline justify-between text-base font-medium mb-1.5">
                    <span className="text-slate-900">{r.label}</span>
                    <span
                      title={formatFullRupees(r.value)}
                      className="text-slate-900 font-semibold tabular-nums"
                    >
                      {formatMoney(r.displayValue)}
                    </span>
                  </div>
                  <div className="w-full h-4 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#b91c1c]"
                      style={{ width: `${Math.max(2, Math.round(r.pctOfRisk * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card
          title="Plan by day"
          subtitle="Click any day bar to inspect its orders"
          className="lg:col-span-7 p-5"
        >
          {chartData.length === 0 ? (
            <p className="text-slate-600">No planned build days in this month.</p>
          ) : (
            <>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    margin={{ top: 6, right: 8, left: 4, bottom: 0 }}
                    onClick={(state) => {
                      const payload = state?.activePayload?.[0]?.payload as { build_date?: string } | undefined;
                      if (payload?.build_date) {
                        navigate(buildHref(`/day/${payload.build_date}`));
                      }
                    }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: "#334155", fontSize: 14 }}
                      interval={isNarrow ? 6 : 2}
                    />
                    <YAxis
                      ticks={yTicks}
                      tickFormatter={(v: number) => formatLakhsAxis(v)}
                      tick={{ fill: "#334155", fontSize: 14 }}
                      width={76}
                    />
                    <Tooltip
                      formatter={(value, name) => [formatFullRupees(Number(value)), String(name)]}
                      labelFormatter={(label, items) => {
                        const row = items?.[0]?.payload as { build_date?: string } | undefined;
                        return row?.build_date ? formatShortDate(row.build_date) : String(label);
                      }}
                    />
                    <Bar
                      dataKey="built_value"
                      name="Built so far"
                      stackId="day"
                      fill="#15803d"
                      isAnimationActive={false}
                      className="cursor-pointer"
                    />
                    <Bar
                      dataKey="likely_to_build_value"
                      name="Likely still to build"
                      stackId="day"
                      fill="#86efac"
                      isAnimationActive={false}
                      className="cursor-pointer"
                    />
                    <Bar
                      dataKey="value_at_risk"
                      name="At risk"
                      stackId="day"
                      fill="#b91c1c"
                      isAnimationActive={false}
                      className="cursor-pointer"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-5 text-sm text-slate-700">
                <span className="inline-flex items-center gap-2">
                  <span className="w-3 h-3 rounded-sm bg-[#15803d]" /> Built so far
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="w-3 h-3 rounded-sm bg-[#86efac]" /> Likely still to build
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="w-3 h-3 rounded-sm bg-[#b91c1c]" /> At risk
                </span>
              </div>
            </>
          )}
        </Card>
      </div>

      <Card
        title="Do these first"
        subtitle="Top 3 actions ranked by plan value gained if resolved"
        className="p-5"
      >
        <div tabIndex={0} className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-sm text-slate-600">
                <th className="py-2 pr-4 font-semibold">Action</th>
                <th className="py-2 pr-4 font-semibold">Owner</th>
                <th className="py-2 pr-4 font-semibold text-right">Gains</th>
                <th className="py-2 font-semibold text-right">Needed by</th>
              </tr>
            </thead>
            <tbody>
              {top3.map((row) => (
                <tr
                  key={row.event}
                  onClick={() => navigate(buildHref("/chase", { highlight: row.event }))}
                  className="border-b border-slate-100 hover:bg-blue-50/50 cursor-pointer"
                >
                  <td className="py-2.5 pr-4 font-medium text-blue-700">
                    <Link
                      to={buildHref("/chase", { highlight: row.event })}
                      onClick={(e) => e.stopPropagation()}
                      className="text-blue-700 hover:underline"
                    >
                      {row.action}
                    </Link>
                  </td>
                  <td className="py-2.5 pr-4 text-slate-800 whitespace-nowrap">
                    {row.owner.name}
                    <span className="text-slate-600 text-sm ml-1.5">({row.owner.role})</span>
                  </td>
                  <td
                    title={formatFullRupees(row.value_gain)}
                    className="py-2.5 pr-4 text-right font-semibold text-[#15803d] tabular-nums whitespace-nowrap"
                  >
                    {formatSignedMoney(row.value_gain)}
                  </td>
                  <td className="py-2.5 text-right text-slate-700 whitespace-nowrap">
                    {formatShortDate(row.needed_by)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3">
          <button
            type="button"
            onClick={() => navigate(buildHref("/chase"))}
            className="text-sm font-semibold text-blue-700 hover:underline cursor-pointer"
          >
            View full chase list
          </button>
        </div>
      </Card>
    </div>
  );
}
