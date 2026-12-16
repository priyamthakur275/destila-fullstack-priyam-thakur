import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { formatMonthFull, formatMonthShort, formatShortDate } from "../format";
import type { MetaResponse } from "../types";

export interface AppScope {
  asOf: string;
  month: string;
  meta: MetaResponse | undefined;
  setScope: (next: { asOf?: string; month?: string }, path?: string) => void;
  buildHref: (path: string, extra?: Record<string, string>) => string;
}

const ScopeContext = createContext<AppScope | null>(null);

export function useScope(): AppScope {
  const ctx = useContext(ScopeContext);
  if (!ctx) throw new Error("useScope must be used within AppShell");
  return ctx;
}

const NAV_LINKS = [
  { label: "Month", path: "/" },
  { label: "Orders", path: "/orders" },
  { label: "Chase list", path: "/chase" },
  { label: "What if", path: "/whatif" },
  { label: "Back-test", path: "/backtest" },
  { label: "Inbox", path: "/inbox" },
  { label: "Data issues", path: "/data" },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  const metaQuery = useQuery({
    queryKey: ["meta"],
    queryFn: api.meta,
    staleTime: Infinity,
  });

  const defaultMonth = metaQuery.data?.default_month ?? "2026-12";
  const defaultAsOf = metaQuery.data?.default_as_of ?? "2026-12-15";

  const month = searchParams.get("month") || defaultMonth;
  const asOf = searchParams.get("as_of") || defaultAsOf;

  const buildHref = (path: string, extra?: Record<string, string>) => {
    const sp = new URLSearchParams();
    sp.set("month", extra?.month ?? month);
    sp.set("as_of", extra?.as_of ?? asOf);
    if (extra) {
      for (const [k, v] of Object.entries(extra)) {
        if (k !== "month" && k !== "as_of" && v !== "") {
          sp.set(k, v);
        }
      }
    }
    return `${path}?${sp.toString()}`;
  };

  const setScope = (next: { asOf?: string; month?: string }, targetPath?: string) => {
    const nextMonth = next.month ?? month;
    const nextAsOf = next.asOf ?? asOf;
    if (targetPath && targetPath !== location.pathname) {
      const sp = new URLSearchParams();
      sp.set("month", nextMonth);
      sp.set("as_of", nextAsOf);
      navigate(`${targetPath}?${sp.toString()}`);
      return;
    }
    const sp = new URLSearchParams(searchParams);
    sp.set("month", nextMonth);
    sp.set("as_of", nextAsOf);
    setSearchParams(sp);
  };

  const months = metaQuery.data?.months ?? [
    { month: "2026-10", version: "2026-10 final", status: "final", plan_version: "2026-10 final", plan_status: "final" },
    { month: "2026-11", version: "2026-11 final", status: "final", plan_version: "2026-11 final", plan_status: "final" },
    { month: "2026-12", version: "2026-12 final", status: "final", plan_version: "2026-12 final", plan_status: "final" },
    { month: "2027-01", version: "2027-01 draft v1", status: "draft", plan_version: "2027-01 draft v1", plan_status: "draft" },
  ];
  const asOfOptions = metaQuery.data?.as_of_options ?? [
    "2026-10-05",
    "2026-10-12",
    "2026-10-19",
    "2026-10-26",
    "2026-11-01",
    "2026-11-02",
    "2026-11-09",
    "2026-11-16",
    "2026-11-23",
    "2026-11-30",
    "2026-12-01",
    "2026-12-07",
    "2026-12-14",
    "2026-12-15",
  ];

  const activeMonthMeta = months.find((m) => m.month === month);
  const isDraft = activeMonthMeta?.status === "draft" || activeMonthMeta?.plan_status === "draft";

  const isNavActive = (path: string) => {
    if (path === "/") return location.pathname === "/" || location.pathname.startsWith("/day/");
    return location.pathname === path || location.pathname.startsWith(`${path}/`);
  };

  return (
    <ScopeContext.Provider value={{ asOf, month, meta: metaQuery.data, setScope, buildHref }}>
      <div className="min-h-screen bg-white text-slate-900">
        <header className="border-b border-slate-200 bg-white sticky top-0 z-30">
          <div className="max-w-[1600px] mx-auto px-6 py-3 flex flex-wrap items-center justify-between gap-4">
            <Link to={buildHref("/")} className="text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap">
              Plan readiness
            </Link>

            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-1" role="tablist" aria-label="Plan months">
                {months.map((m) => {
                  const selected = m.month === month;
                  const label = `${formatMonthShort(m.month)}${m.status === "draft" ? " (draft)" : ""}`;
                  return (
                    <button
                      key={m.month}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setScope({ month: m.month })}
                      className={`px-3 py-1.5 rounded-md text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        selected
                          ? "bg-blue-700 text-white"
                          : "text-slate-700 hover:bg-slate-200/70"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <span className="font-medium whitespace-nowrap">As of</span>
                <select
                  aria-label="As of date"
                  value={asOf}
                  onChange={(e) => setScope({ asOf: e.target.value })}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700"
                >
                  {asOfOptions.map((dt) => (
                    <option key={dt} value={dt}>
                      {formatShortDate(dt)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <nav aria-label="Primary navigation" className="flex flex-wrap items-center gap-1">
              {NAV_LINKS.map((item) => {
                const active = isNavActive(item.path);
                return (
                  <Link
                    key={item.path}
                    to={buildHref(item.path)}
                    className={`px-3 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap ${
                      active
                        ? "bg-blue-50 text-blue-700"
                        : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>
        </header>

        {isDraft && (
          <div className="bg-[#fffbeb] border-b border-[#fde68a] text-[#b45309]">
            <div className="max-w-[1600px] mx-auto px-6 py-2.5 flex items-center gap-2.5 text-base font-medium">
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M8 1.8L14.5 13.2H1.5L8 1.8Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                <path d="M8 6V9.3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                <circle cx="8" cy="11.4" r="0.8" fill="currentColor" />
              </svg>
              <span>{formatMonthFull(month)} is a draft plan. Numbers will change when it is final.</span>
            </div>
          </div>
        )}

        <main className="max-w-[1600px] mx-auto px-6 py-6">{children}</main>
      </div>
    </ScopeContext.Provider>
  );
}
