import { Fragment } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { useScope } from "../scope";
import { Breadcrumbs, CalculatingSkeleton, Card, ErrorBanner } from "../components/Status";
import { formatMoney, formatMonthFull } from "../format";
import type { DataIssueItem } from "../types";

const MONEY_IMPACT_ORDER = ["D1", "D4", "D3", "D6", "D7"];

function formatIssueMetric(issue: DataIssueItem): { big: string; detail?: string; parts?: string[] } {
  const c = issue.count;
  if (typeof c === "number") {
    if (issue.id === "D14") {
      return {
        big: String(c),
        detail: `${c} ${c === 1 ? "line differs" : "lines differ"} at this cutoff date`,
      };
    }
    return { big: String(c) };
  }
  if (issue.id === "D1") {
    return {
      big: `${formatMoney(Number(c.naive))} → ${formatMoney(Number(c.deduplicated))}`,
      detail: "Raw total vs counted once per product and build day",
    };
  }
  if (issue.id === "D4") {
    return {
      big: `${c.parts} ${Number(c.parts) === 1 ? "part" : "parts"} · ${c.ledger_covered} of ${c.inbox_rows} covered`,
      detail: "Approved parts missing from stock snapshots",
    };
  }
  if (issue.id === "D5") {
    return {
      big: "1 Nov check used the 26 Oct stock count",
      detail: "since there is no snapshot on 1 Nov",
    };
  }
  if (issue.id === "D8") {
    return {
      big: `${c.empty_gate_dates} empty · ${c.grn_before_gate} reversed`,
      detail: "Missing gate entries and GRN earlier than gate",
    };
  }
  if (issue.id === "D13") {
    return {
      big: `${c.receipts} / ${c.quality_checks}`,
      detail: `vs ${c.receipts_spec} / ${c.quality_checks_spec} in documentation`,
    };
  }
  if (issue.id === "D15") {
    const parts = Object.entries(c).map(([k, v]) => `${k} ${v}`);
    return {
      big: parts.join(" · "),
      parts,
      detail: "Purchase order headers by billing currency (1,558 total)",
    };
  }
  return { big: JSON.stringify(c) };
}

export function DataIssuesPage() {
  const { asOf, month, buildHref } = useScope();

  const query = useQuery({
    queryKey: ["data-issues", asOf, month],
    queryFn: () => api.dataIssues(asOf, month),
  });

  if (query.isLoading) return <CalculatingSkeleton />;
  if (query.error) return <ErrorBanner message={(query.error as Error).message} />;
  const data = query.data;
  if (!data) return null;

  const sorted = [...data.issues].sort((a, b) => {
    const ia = MONEY_IMPACT_ORDER.indexOf(a.id);
    const ib = MONEY_IMPACT_ORDER.indexOf(b.id);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return Number(a.id.slice(1)) - Number(b.id.slice(1));
  });

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: formatMonthFull(month), to: buildHref("/") },
          { label: "Data issues" },
        ]}
      />

      <div>
        <h1 className="text-[40px] leading-tight font-bold text-slate-900">Data issues handled</h1>
        <p className="text-base text-slate-600 mt-1">
          Known traps in the raw exports, ordered with money-impacting issues first
        </p>
      </div>

      {sorted.length === 0 ? (
        <Card>
          <p className="text-slate-600">No data issues reported.</p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {sorted.map((issue) => {
          const metric = formatIssueMetric(issue);
          const changesMoney = MONEY_IMPACT_ORDER.includes(issue.id);
          return (
            <Card key={issue.id} className={changesMoney ? "border-blue-200" : ""}>
              <div className="flex items-center justify-between gap-2 text-sm font-semibold text-slate-600">
                <span>{issue.id}</span>
                {changesMoney && <span className="text-blue-700">Affects rupee totals</span>}
              </div>
              <div
                className={
                  issue.id === "D15"
                    ? "mt-2 text-[26px] md:text-[28px] lg:text-[24px] xl:text-[26px] lg:whitespace-nowrap leading-tight font-bold text-slate-900 tabular-nums"
                    : "mt-2 text-[32px] leading-tight font-bold text-slate-900 tabular-nums"
                }
              >
                {metric.parts
                  ? metric.parts.map((part, idx) => (
                      <Fragment key={part}>
                        {idx > 0 ? " · " : ""}
                        <span className="whitespace-nowrap">{part}</span>
                      </Fragment>
                    ))
                  : metric.big}
              </div>
              {metric.detail && <p className="text-sm text-slate-600 mt-0.5">{metric.detail}</p>}
              <h2 className="mt-3 text-lg font-semibold text-slate-900">{issue.title}</h2>

              <dl className="mt-3 space-y-2 text-sm">
                <div>
                  <dt className="font-semibold text-slate-700">What we did</dt>
                  <dd className="text-slate-600">{issue.rule}</dd>
                </div>
                <div>
                  <dt className="font-semibold text-slate-700">Where you see it</dt>
                  <dd className="text-slate-600">{issue.where_shown}</dd>
                </div>
                {issue.examples.length > 0 && (
                  <div>
                    <dt className="font-semibold text-slate-700">Examples</dt>
                    <dd className="text-slate-600 break-words">{issue.examples.join(", ")}</dd>
                  </div>
                )}
              </dl>
            </Card>
          );
        })}
        </div>
      )}
    </div>
  );
}
