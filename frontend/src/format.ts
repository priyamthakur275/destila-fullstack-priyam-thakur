const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;
const MONTHS_FULL = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export function formatIndianInt(value: number): string {
  const neg = value < 0;
  const rounded = Math.round(Math.abs(value));
  const str = String(rounded);
  if (str.length <= 3) {
    return `${neg ? "-" : ""}${str}`;
  }
  const last3 = str.slice(-3);
  const head = str.slice(0, -3);
  const groupedHead = head.replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}${groupedHead},${last3}`;
}

export function formatFullRupees(value: number): string {
  if (!Number.isFinite(value)) return "₹0";
  const neg = value < 0;
  return `${neg ? "-" : ""}₹${formatIndianInt(Math.abs(value))}`;
}

export function formatMoney(value: number): string {
  if (!Number.isFinite(value)) return "₹0";
  const neg = value < 0;
  const abs = Math.abs(value);
  const sign = neg ? "-" : "";

  if (abs >= 9_995_000) {
    const tenths = Math.round((abs + 1e-6) / 1_000_000);
    return `${sign}₹${(tenths / 10).toFixed(1)} Cr`;
  }
  if (abs >= 100_000) {
    const tenths = Math.round((abs + 1e-6) / 10_000);
    return `${sign}₹${(tenths / 10).toFixed(1)} L`;
  }
  return `${sign}₹${formatIndianInt(abs)}`;
}

export function formatSignedMoney(value: number): string {
  if (value > 0) return `+${formatMoney(value)}`;
  if (value < 0) return formatMoney(value);
  return "₹0";
}

export function formatLakhsAxis(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "₹0";
  const lakhs = Math.round(value / 100_000);
  return `₹${formatIndianInt(lakhs)} L`;
}

export function moneyStepForTotal(total: number): number {
  const abs = Math.abs(total);
  if (abs >= 9_995_000) return 1_000_000;
  if (abs >= 100_000) return 10_000;
  return 1;
}

/**
 * Allocate parts using the largest-remainder method so that displayed parts
 * rounded at the total's display precision add up identically to the total.
 */
export function allocatePartsToTotal(parts: number[], explicitTotal?: number): number[] {
  const rawTotal = explicitTotal ?? parts.reduce((acc, v) => acc + v, 0);
  if (parts.length === 0) return [];
  if (rawTotal <= 0) return parts.map(() => 0);

  const step = moneyStepForTotal(rawTotal);
  const nonZeroSameTier = parts.every(
    (v) =>
      v === 0 ||
      (step === 1_000_000 && v >= 9_995_000) ||
      (step === 10_000 && v >= 100_000 && v < 9_995_000) ||
      step === 1,
  );
  if (!nonZeroSameTier) {
    return parts.slice();
  }

  const targetUnits = Math.round((rawTotal + 1e-6) / step);
  const rawSum = parts.reduce((acc, v) => acc + Math.max(0, v), 0);
  const scale = rawSum > 0 ? (rawTotal / rawSum) : 1;

  const exact = parts.map((v) => (Math.max(0, v) * scale) / step);
  const floors = exact.map((e) => Math.floor(e + 1e-9));
  let remainder = targetUnits - floors.reduce((acc, f) => acc + f, 0);

  const ranked = exact
    .map((e, idx) => ({ idx, frac: e - floors[idx], val: parts[idx] }))
    .filter((item) => item.val > 0)
    .sort((a, b) => b.frac - a.frac || b.val - a.val || a.idx - b.idx);

  let cursor = 0;
  while (remainder > 0 && ranked.length > 0) {
    floors[ranked[cursor % ranked.length].idx] += 1;
    remainder -= 1;
    cursor += 1;
  }
  while (remainder < 0 && ranked.length > 0) {
    const rev = ranked[ranked.length - 1 - (cursor % ranked.length)];
    if (floors[rev.idx] > 0) {
      floors[rev.idx] -= 1;
      remainder += 1;
    }
    cursor += 1;
    if (cursor > ranked.length * 4) break;
  }

  return floors.map((u) => u * step);
}

export function formatShare(share: number): string {
  if (!Number.isFinite(share)) return "0%";
  if (share <= 0) return "0%";
  if (share >= 0.995) {
    return `${Math.round(share * 100)}%`;
  }
  const pct = Math.min(99, Math.round(share * 100));
  return `${pct}%`;
}

export function formatPieces(qty: number): string {
  return `${formatIndianInt(Math.round(qty))} pcs`;
}

function parseIsoDateParts(iso: string): { year: number; month: number; day: number } | null {
  const clean = iso.slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parsed = parseIsoDateParts(iso);
  if (!parsed) return iso;
  const dt = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day));
  const wd = WEEKDAYS[dt.getUTCDay()];
  const mon = MONTHS_SHORT[parsed.month - 1];
  return `${wd} ${parsed.day} ${mon}`;
}

export function formatDayAxis(iso: string | null | undefined): string {
  if (!iso) return "";
  const parsed = parseIsoDateParts(iso);
  if (!parsed) return iso;
  const dt = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day));
  const wd = WEEKDAYS[dt.getUTCDay()];
  return `${wd} ${parsed.day}`;
}

export function formatDateWithYear(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parsed = parseIsoDateParts(iso);
  if (!parsed) return iso;
  const mon = MONTHS_SHORT[parsed.month - 1];
  return `${parsed.day} ${mon} ${parsed.year}`;
}

export function formatMonthShort(month: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return month;
  return MONTHS_SHORT[Number(m[2]) - 1] ?? month;
}

export function formatMonthFull(month: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return month;
  return MONTHS_FULL[Number(m[2]) - 1] ?? month;
}

export function formatMonthEndDate(month: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return month;
  const y = Number(m[1]);
  const monIdx = Number(m[2]);
  const lastDay = new Date(Date.UTC(y, monIdx, 0)).getUTCDate();
  return `${lastDay} ${MONTHS_SHORT[monIdx - 1]}`;
}

export function tomorrowIso(asOf: string): string {
  const parsed = parseIsoDateParts(asOf);
  if (!parsed) return asOf;
  const dt = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + 1));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatSupplyType(kind: string, poApproved?: boolean | null): string {
  if (kind === "po") {
    return poApproved === false ? "Waiting for approval" : "With supplier";
  }
  if (kind === "balance") return "Balance due";
  if (kind === "qc") return "In quality check";
  if (kind === "no_po") return "No PO yet";
  if (kind === "bom_pending") return "Design not approved";
  return kind;
}

export interface CutoffGapSummary {
  count: number;
  maxAbs: string;
  typical: string;
}

export interface DayFlagsSummary {
  label: string;
  tone: "green" | "amber" | "red";
  tooltip: string;
}

export function summarizeDayFlags(flags: string[]): DayFlagsSummary {
  const total = flags.length;
  if (total === 0) {
    return { label: "On track", tone: "green", tooltip: "No scheduled lines" };
  }
  const behind = flags.filter((f) => f === "Behind plan").length;
  const unlikely = flags.filter((f) => f === "Unlikely on the day").length;
  const atRisk = flags.filter((f) => f === "At risk").length;
  const unit = total === 1 ? "line" : "lines";

  const counts = new Map<string, number>();
  for (const f of flags) {
    counts.set(f, (counts.get(f) ?? 0) + 1);
  }
  const tooltip = Array.from(counts.entries())
    .map(([flag, count]) => `${count} ${flag}`)
    .join(" · ");

  if (behind > 0) {
    return { label: `${behind} of ${total} ${unit} behind plan`, tone: "amber", tooltip };
  }
  if (unlikely > 0) {
    return { label: `${unlikely} of ${total} ${unit} unlikely`, tone: "red", tooltip };
  }
  if (atRisk > 0) {
    return { label: `${atRisk} of ${total} ${unit} at risk`, tone: "amber", tooltip };
  }
  return { label: "On track", tone: "green", tooltip };
}

export function summarizeCutoffGaps(rows: { gap_pts: number }[]): CutoffGapSummary | null {
  const absGaps = rows
    .map((r) => Math.abs(r.gap_pts))
    .filter((v) => Number.isFinite(v));
  if (absGaps.length === 0) return null;
  const maxVal = Math.max(...absGaps);
  const meanVal = absGaps.reduce((acc, v) => acc + v, 0) / absGaps.length;
  return {
    count: absGaps.length,
    maxAbs: maxVal.toFixed(1),
    typical: meanVal.toFixed(1),
  };
}
