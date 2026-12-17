import type {
  BacktestCutoffsResponse,
  BacktestResponse,
  ChaseResponse,
  DataIssuesResponse,
  DayResponse,
  InboxResponse,
  MetaResponse,
  MonthResponse,
  OrderDetailResponse,
  OrdersListResponse,
  PoDetailResponse,
  ProductDetailResponse,
  VendorDetailResponse,
  WhatIfOptionsResponse,
  WhatIfResponse,
} from "./types";

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body.detail) msg = body.detail;
    } catch {
      // ignore non-json error body
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

function qs(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export const api = {
  meta: () => fetchJson<MetaResponse>("/api/meta"),
  month: (asOf: string, month: string) =>
    fetchJson<MonthResponse>(`/api/month${qs({ as_of: asOf, month })}`),
  day: (date: string, asOf: string, month: string) =>
    fetchJson<DayResponse>(`/api/days/${encodeURIComponent(date)}${qs({ as_of: asOf, month })}`),
  orders: (asOf: string, month: string) =>
    fetchJson<OrdersListResponse>(`/api/orders${qs({ as_of: asOf, month })}`),
  order: (soId: string, asOf: string, month: string) =>
    fetchJson<OrderDetailResponse>(`/api/orders/${encodeURIComponent(soId)}${qs({ as_of: asOf, month })}`),
  product: (soId: string, fgCode: string, asOf: string, month: string) =>
    fetchJson<ProductDetailResponse>(
      `/api/orders/${encodeURIComponent(soId)}/products/${encodeURIComponent(fgCode)}${qs({ as_of: asOf, month })}`,
    ),
  po: (poId: string, asOf: string, month: string) =>
    fetchJson<PoDetailResponse>(`/api/pos/${encodeURIComponent(poId)}${qs({ as_of: asOf, month })}`),
  vendor: (vendorId: string, asOf: string, month: string) =>
    fetchJson<VendorDetailResponse>(`/api/vendors/${encodeURIComponent(vendorId)}${qs({ as_of: asOf, month })}`),
  chase: (asOf: string, month: string, limit = 500) =>
    fetchJson<ChaseResponse>(`/api/chase${qs({ as_of: asOf, month, limit })}`),
  whatifOptions: (asOf: string, month: string) =>
    fetchJson<WhatIfOptionsResponse>(`/api/whatif-options${qs({ as_of: asOf, month })}`),
  whatif: (asOf: string, month: string, overrides: Record<string, string>) =>
    fetchJson<WhatIfResponse>("/api/whatif", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ as_of: asOf, month, overrides }),
    }),
  backtest: (asOf: string, month: string, extra?: { plan_until?: string; horizon_end?: string }) =>
    fetchJson<BacktestResponse>(
      `/api/backtest${qs({ as_of: asOf, month, ...extra })}`,
    ),
  backtestCutoffs: () => fetchJson<BacktestCutoffsResponse>("/api/backtest/cutoffs"),
  dataIssues: (asOf: string, month: string) =>
    fetchJson<DataIssuesResponse>(`/api/data-issues${qs({ as_of: asOf, month })}`),
  inbox: (asOf: string, month: string) =>
    fetchJson<InboxResponse>(`/api/inbox${qs({ as_of: asOf, month })}`),
};
