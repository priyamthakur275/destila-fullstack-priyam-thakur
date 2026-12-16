import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/Layout";
import { BacktestPage } from "./pages/BacktestPage";
import { ChasePage } from "./pages/ChasePage";
import { DataIssuesPage } from "./pages/DataIssuesPage";
import { DayPage } from "./pages/DayPage";
import { InboxPage } from "./pages/InboxPage";
import { MonthPage } from "./pages/MonthPage";
import { OrderDetailPage } from "./pages/OrderDetailPage";
import { OrdersPage } from "./pages/OrdersPage";
import { PoDetailPage } from "./pages/PoDetailPage";
import { ProductDetailPage } from "./pages/ProductDetailPage";
import { VendorDetailPage } from "./pages/VendorDetailPage";
import { WhatIfPage } from "./pages/WhatIfPage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export function AppRoutes() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<MonthPage />} />
        <Route path="/day/:date" element={<DayPage />} />
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="/orders/:so" element={<OrderDetailPage />} />
        <Route path="/orders/:so/products/:fg" element={<ProductDetailPage />} />
        <Route path="/pos/:po" element={<PoDetailPage />} />
        <Route path="/vendors/:vendor" element={<VendorDetailPage />} />
        <Route path="/chase" element={<ChasePage />} />
        <Route path="/whatif" element={<WhatIfPage />} />
        <Route path="/backtest" element={<BacktestPage />} />
        <Route path="/inbox" element={<InboxPage />} />
        <Route path="/data" element={<DataIssuesPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppShell>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
