export type Tone = "green" | "amber" | "red" | "neutral";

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
