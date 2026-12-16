import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { formatFullRupees, formatMoney } from "../format";

export type Tone = "green" | "amber" | "red" | "neutral";

const TONE_CLASSES: Record<Tone, string> = {
  green: "bg-[#f0fdf4] text-[#15803d] border-[#bbf7d0]",
  amber: "bg-[#fffbeb] text-[#b45309] border-[#fde68a]",
  red: "bg-[#fef2f2] text-[#b91c1c] border-[#fecaca]",
  neutral: "bg-slate-100 text-slate-800 border-slate-200",
};

function ToneIcon({ tone }: { tone: Tone }) {
  if (tone === "green") {
    return (
      <svg className="w-4 h-4 shrink-0" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.5" />
        <path d="M5 8.2L7 10.2L11.2 5.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (tone === "amber") {
    return (
      <svg className="w-4 h-4 shrink-0" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M8 1.8L14.5 13.2H1.5L8 1.8Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M8 6V9.3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="8" cy="11.4" r="0.8" fill="currentColor" />
      </svg>
    );
  }
  if (tone === "red") {
    return (
      <svg className="w-4 h-4 shrink-0" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.5" />
        <path d="M5.6 5.6L10.4 10.4M10.4 5.6L5.6 10.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="8" cy="8" r="2" fill="currentColor" />
    </svg>
  );
}

export function StatusChip({
  tone,
  label,
  title,
}: {
  tone: Tone;
  label: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-sm font-medium whitespace-nowrap ${TONE_CLASSES[tone]}`}
    >
      <ToneIcon tone={tone} />
      <span>{label}</span>
    </span>
  );
}

export function dayFlagTone(flag: string): Tone {
  if (flag === "Built" || flag === "On track") return "green";
  if (flag === "At risk" || flag === "Behind plan") return "amber";
  if (flag === "Unlikely on the day") return "red";
  return "neutral";
}

export function partStatusTone(status: string): Tone {
  if (status === "In stores" || status === "Common stock" || status === "On the way") return "green";
  if (status === "Waiting on supply") return "amber";
  if (status.startsWith("No PO")) return "red";
  return "neutral";
}

export function severityTone(sev: string): Tone {
  if (sev === "Critical") return "red";
  if (sev === "Warning") return "amber";
  return "neutral";
}

export function MoneyText({
  value,
  signed = false,
  className = "",
}: {
  value: number;
  signed?: boolean;
  className?: string;
}) {
  const formatted = signed && value > 0 ? `+${formatMoney(value)}` : formatMoney(value);
  return (
    <span title={formatFullRupees(value)} className={`tabular-nums ${className}`}>
      {formatted}
    </span>
  );
}

export function CalculatingSkeleton({ label = "Calculating…" }: { label?: string }) {
  return (
    <div className="space-y-6 py-4" aria-busy="true">
      <div className="flex items-center gap-3 text-slate-700 font-medium">
        <span className="inline-block w-3 h-3 rounded-full bg-blue-700 animate-pulse" />
        <span>{label}</span>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="h-32 rounded-xl bg-slate-100 animate-pulse" />
        <div className="h-32 rounded-xl bg-slate-100 animate-pulse" />
        <div className="h-32 rounded-xl bg-slate-100 animate-pulse" />
      </div>
      <div className="h-64 rounded-xl bg-slate-100 animate-pulse" />
    </div>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-[#fecaca] bg-[#fef2f2] p-5 text-[#b91c1c] flex items-center gap-3">
      <ToneIcon tone="red" />
      <span className="font-medium">{message}</span>
    </div>
  );
}

export function Breadcrumbs({
  items,
}: {
  items: { label: string; to?: string }[];
}) {
  return (
    <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center gap-2 text-sm text-slate-600">
      {items.map((item, idx) => (
        <span key={`${item.label}-${idx}`} className="inline-flex items-center gap-2">
          {idx > 0 && <span aria-hidden="true" className="text-slate-400">›</span>}
          {item.to ? (
            <Link to={item.to} className="text-blue-700 hover:underline font-medium">
              {item.label}
            </Link>
          ) : (
            <span className="text-slate-900 font-medium">{item.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

export function Card({
  title,
  subtitle,
  right,
  children,
  className = "",
}: {
  title?: string;
  subtitle?: string;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-xl border border-slate-200 bg-white p-6 ${className}`}>
      {(title || right) && (
        <div className="flex flex-wrap items-baseline justify-between gap-3 mb-4">
          <div>
            {title && <h2 className="text-xl font-semibold text-slate-900">{title}</h2>}
            {subtitle && <p className="text-sm text-slate-600 mt-0.5">{subtitle}</p>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}
