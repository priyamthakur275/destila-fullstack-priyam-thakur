import { formatSupplyType } from "./format";
import type { ChaseRow, InboxRow } from "./types";

export type CsvCell = string | number | boolean | null | undefined;

const FORMULA_PREFIX_RE = /^[=+\-@]/;

export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  let text = String(value);
  if (FORMULA_PREFIX_RE.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildCsv(headers: string[], rows: CsvCell[][]): string {
  const lines = [
    headers.map((h) => csvCell(h)).join(","),
    ...rows.map((row) => row.map((cell) => csvCell(cell)).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadCsv(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function buildChaseCsv(rows: ChaseRow[]): string {
  const headers = [
    "Rank",
    "Action",
    "Owner",
    "Role",
    "Type",
    "Gains (INR)",
    "Needed by",
    "Orders affected",
    "PO",
    "Supplier",
    "Parts",
  ];
  const dataRows: CsvCell[][] = rows.map((r) => [
    r.rank,
    r.action,
    r.owner.name,
    r.owner.role,
    formatSupplyType(r.kind, r.po_approved),
    Math.round(r.value_gain * 100) / 100,
    r.needed_by,
    r.orders_affected.map((o) => `${o.so_id} (${o.fg_code})`).join("; "),
    r.po_id ?? "",
    r.vendor?.name ?? "",
    r.parts.map((p) => p.name).join("; "),
  ]);
  return buildCsv(headers, dataRows);
}

export function buildInboxCsv(rows: InboxRow[]): string {
  const headers = [
    "Customer",
    "Order",
    "Due date",
    "Product",
    "Product code",
    "Build date",
    "Part",
    "Part code",
    "Needed (pcs)",
    "Stores check (pcs)",
    "Stage",
    "Days in stage",
    "Severity",
    "Root cause",
    "Owner",
    "Supplier",
    "PO",
    "At risk (INR)",
    "Counted once",
  ];
  const dataRows: CsvCell[][] = rows.map((r) => [
    r.customer,
    r.so_id,
    r.so_due_date,
    r.fg_name,
    r.fg_code,
    r.build_date,
    r.rm_name,
    r.rm_code,
    r.qty_needed,
    r.ledger_usable ?? "",
    r.stage,
    r.days_in_stage,
    r.severity,
    r.root_cause,
    r.owner,
    r.vendor ?? "",
    r.po_id ?? "",
    r.value_at_risk ?? "",
    r.var_counted,
  ]);
  return buildCsv(headers, dataRows);
}
