import { describe, expect, it } from "vitest";
import {
  allocatePartsToTotal,
  formatDateWithYear,
  formatDayAxis,
  formatFullRupees,
  formatLakhsAxis,
  formatMoney,
  formatPieces,
  formatShare,
  formatShortDate,
  summarizeCutoffGaps,
  summarizeDayFlags,
} from "./format";

describe("money formatting", () => {
  it("switches cleanly at the crore/lakh boundary without ever showing 100.0 L", () => {
    expect(formatMoney(9_995_000)).toBe("₹1.0 Cr");
    expect(formatMoney(9_999_999)).toBe("₹1.0 Cr");
    expect(formatMoney(10_000_000)).toBe("₹1.0 Cr");
    expect(formatMoney(134_457_622)).toBe("₹13.4 Cr");
    expect(formatMoney(9_994_999)).toBe("₹99.9 L");
  });

  it("formats lakhs and plain rupees accurately", () => {
    expect(formatMoney(999_950)).toBe("₹10.0 L");
    expect(formatMoney(4_260_000)).toBe("₹42.6 L");
    expect(formatMoney(8_452)).toBe("₹8,452");
    expect(formatFullRupees(134_457_622)).toBe("₹13,44,57,622");
  });
});

describe("percent, dates, and pieces", () => {
  it("rounds shares to whole percent and only shows 100% at >= 0.995", () => {
    expect(formatShare(0.4277)).toBe("43%");
    expect(formatShare(0.9949)).toBe("99%");
    expect(formatShare(0.995)).toBe("100%");
    expect(formatShare(1.0)).toBe("100%");
    expect(formatShare(0)).toBe("0%");
  });

  it("formats dates, pieces, and uniform lakh y-axis ticks cleanly", () => {
    expect(formatShortDate("2026-12-15")).toBe("Tue 15 Dec");
    expect(formatDayAxis("2026-12-15")).toBe("Tue 15");
    expect(formatDateWithYear("2026-12-15")).toBe("15 Dec 2026");
    expect(formatPieces(1200)).toBe("1,200 pcs");
    expect(formatLakhsAxis(0)).toBe("₹0");
    expect(formatLakhsAxis(3_000_000)).toBe("₹30 L");
    expect(formatLakhsAxis(12_000_000)).toBe("₹120 L");
  });
});

describe("largest-remainder allocation", () => {
  it("ensures displayed at-risk reasons sum exactly to the displayed total", () => {
    const total = 134_457_622; // displays as ₹13.4 Cr
    const parts = [81_956_338, 52_501_284]; // naive rounding: 8.2 + 5.3 = 13.5 != 13.4
    const allocated = allocatePartsToTotal(parts, total);
    const labels = allocated.map((v) => formatMoney(v));
    expect(labels).toEqual(["₹8.2 Cr", "₹5.2 Cr"]);

    const sumTenths = allocated.reduce((acc, v) => acc + Math.round(v / 1_000_000), 0);
    expect(sumTenths).toBe(Math.round(total / 1_000_000));
  });

  it("ensures all 7 inbox stages sum to the displayed ₹34.8 Cr total", () => {
    const total = 347_967_769; // displays as ₹34.8 Cr
    const stages = [
      14_968_127,
      28_477_131,
      27_516_091,
      110_276_627,
      16_340_151,
      22_551_831,
      127_837_811,
    ];
    const allocated = allocatePartsToTotal(stages, total);
    const sumTenths = allocated.reduce((acc, v) => acc + Math.round(v / 1_000_000), 0);
    expect(sumTenths).toBe(Math.round(total / 1_000_000));
  });
});

describe("backtest cutoff gap summary", () => {
  it("computes N, maxAbs, and typical from 7 normal rows with mixed signs", () => {
    const res = summarizeCutoffGaps([
      { gap_pts: -1.8156 },
      { gap_pts: -4.9388 },
      { gap_pts: -6.4485 },
      { gap_pts: -4.4894 },
      { gap_pts: 1.9899 },
      { gap_pts: 2.7477 },
      { gap_pts: 2.4687 },
    ]);
    expect(res).toEqual({ count: 7, maxAbs: "6.4", typical: "3.6" });
  });

  it("handles a single negative or positive row and empty lists", () => {
    expect(summarizeCutoffGaps([{ gap_pts: -3.24 }])).toEqual({
      count: 1,
      maxAbs: "3.2",
      typical: "3.2",
    });
    expect(summarizeCutoffGaps([{ gap_pts: -4 }, { gap_pts: 2 }])).toEqual({
      count: 2,
      maxAbs: "4.0",
      typical: "3.0",
    });
    expect(summarizeCutoffGaps([])).toBeNull();
  });
});

describe("order day flags summary", () => {
  it("matches the orders page wording, singular/plural, priority, and tooltip", () => {
    expect(summarizeDayFlags(["Unlikely on the day", "Unlikely on the day", "Unlikely on the day"])).toEqual({
      label: "3 of 3 lines unlikely",
      tone: "red",
      tooltip: "3 Unlikely on the day",
    });
    expect(summarizeDayFlags(["Behind plan", "Unlikely on the day"])).toEqual({
      label: "1 of 2 lines behind plan",
      tone: "amber",
      tooltip: "1 Behind plan · 1 Unlikely on the day",
    });
    expect(summarizeDayFlags(["At risk"])).toEqual({
      label: "1 of 1 line at risk",
      tone: "amber",
      tooltip: "1 At risk",
    });
    expect(summarizeDayFlags(["On track", "Built"])).toEqual({
      label: "On track",
      tone: "green",
      tooltip: "1 On track · 1 Built",
    });
  });
});
