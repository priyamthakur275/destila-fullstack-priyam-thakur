import { createContext, useContext } from "react";
import type { MetaResponse } from "./types";

export interface AppScope {
  asOf: string;
  month: string;
  meta: MetaResponse | undefined;
  setScope: (next: { asOf?: string; month?: string }, path?: string) => void;
  buildHref: (path: string, extra?: Record<string, string>) => string;
}

export const ScopeContext = createContext<AppScope | null>(null);

export function useScope(): AppScope {
  const ctx = useContext(ScopeContext);
  if (!ctx) throw new Error("useScope must be used within AppShell");
  return ctx;
}
