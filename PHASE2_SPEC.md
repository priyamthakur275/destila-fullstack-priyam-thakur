# Plan Readiness Score — locked engine spec (Phase 2)

Status: locked 16 Dec 2026 (rev 2: draft-plan support, what-if overrides, chase list in the reference engine). Every number in this file was produced by `engine_ref.py` on the pack data.
`engine_ref.py` is the reference implementation. The app engine must reproduce its outputs (see section 8).

---

## 1. What the score means

**Plan Readiness (month)** = the share of this month's planned value that we expect to be built by month end,
given the parts in stores, in quality check and on order today.

- Unit of plan: one line of the month's plan. `select_plan(month)` takes the month's **final** version if one exists, otherwise its **latest draft** version. It returns `plan_version` and `plan_status`, and every API response and screen shows a "Draft plan" label when the status is draft (January: `2027-01 draft v1`).
- Backlog and history always use **final** versions only.
- Already built this month counts as done (100%). The rest gets a probability between 0 and 1.
- Weighted by order value: `planned_qty × unit_price` from the sales-order line (`so_id`, `fg_code`).
- The same expected units roll up to day, order, product and month. Totals always add up (one number everywhere).
- Day view groups the same expected units by **planned build date**. Each line also gets a flag, "ready on its planned day", computed with the build date as the deadline. This flag is a label, never a second score.

Headline as of 15 Dec: **42.8% of December's plan value (42.2% of units), ₹13.45 Cr at risk**. January draft: 40.2%.

## 2. Inputs as of a date `t` (no look-ahead)

`t` is the start of the day. Everything used must be dated strictly before `t`.

| Source | Filter |
|---|---|
| POs | `created_at < t`; approved only if `approved_at < t` (otherwise draft at `t`) |
| PO lines | deduplicated on `po_line_id`; received qty **recomputed from receipts with `grn_date < t`** (never use the `qty_received` column, which is today's value) |
| Receipts | `grn_date < t` |
| QC | `checked_at < t`; a receipt with no QC before `t` is "in quality check" |
| Builds | `build_date < t`; **all rows kept** (duplicate rows are real batches, see Data rule D3) |
| Stock | latest snapshot `s0 ≤ t` + QC passed in `[s0, t)` − BOM consumption of builds in `[s0, t)` |

Snapshots are taken at the **start of the day**. Proof: over all 11 snapshot steps, this ledger matches 13,800 of 13,807 (rm, order) pairs. End-of-day reading gives 12,609. Dropping duplicate builds gives 13,603.

## 3. Algorithm

For each plan line `L` (sorted by build date, then `plan_line_id`):

1. **Built credit.** Within the month, builds for (`so_id`, `fg_code`) are used up against that pair's lines in date order. `todo = planned − credited`.
2. **Blocked products.** If the FG has any `pending` BOM line, then `p = 0` and the reason is "BOM not approved" (CH-90-BC, HB-4B-BR).
3. **Supply per part.** For each BOM part `r` with need `todo × qty_per_fg`:
   - Common-pool parts (`so_id` empty in snapshots, 10 parts, no POs, 20k–59k on hand) are not constrained.
   - Pegged parts: `free = stock(r, so) − already claimed by earlier lines of the same order`.
   - Then the incoming lots for (r, so) in this order:
     1. in quality check, qty × vendor yield
     2. open balance of a part-received line
     3. approved open PO line
     4. draft PO line
   - Each lot qty is reduced by the vendor's QC pass rate.
4. **Unit segments.** Build each part's coverage curve: units coverable by stock alone, then by each lot added in turn. Cut the line's `todo` units at every coverage point of every part. Each segment needs a known set of **delivery events**.
5. **Events.** An event is one PO (all lines of a PO arrive on one truck, so counted **once** even if it carries several parts), one part-received balance, or one receipt in QC.
   - `P(segment) = Π P(event)` over distinct events.
   - A segment that no known supply can cover gets `late_cover_rate × min(1, days_left/30)` (reason "No PO yet").
6. `expected_qty(L) = credited + Σ segment_units × P(segment)`.

### Event probability `P(event usable by deadline)`

- Deadline (month score) = month end − `ready_buffer_days`. Deadline (day flag) = build date − `ready_buffer_days`.
- Usable = arrival + `qc_lag_days`. So the window is `days = deadline − qc_lag − t + 1`.
- **Approved PO:** piecewise-constant daily arrival rate `h(age)` by age band since approval, per lane, times a shrunk vendor factor:
  `P = 1 − exp(−Σ_{k=age}^{age+days−1} h(k) × f_vendor)`
- **Vendor factor:** `f = (arrivals + k) / (expected arrivals under lane rate + k)`, with `k = 10`.
- **Draft PO:** approval rate by age since creation (same band model), combined with the arrival rate starting at approval.
- **Part-received balance:** rate of second deliveries, by days since the first delivery.
- **In QC:** 1 if `deadline ≥ t`.
- All rates are fitted with censoring. Open lines count as exposure up to `t`, so slow POs are not silently dropped.

Why rates and not promised dates: promised lead time has a median of 3 days on both lanes. Actual time to GRN has a median of 14 days domestic and 21 days import. Delivered POs arrive a median of 52 days before the build that needs them, so the risk sits in the few POs that stay open. A constant rate fits those: domestic 0.046/day and import 0.036/day for ages 30+. This held at all three cut dates (1 Nov, 1 Dec, 15 Dec).

## 4. Parameters (feeds 01_PARAMETERS.md)

| Parameter | Value | How set | Evidence |
|---|---|---|---|
| `horizon` | month end | back-test | v2→v3: 34%→47% predicted vs 54% actual. Builds slip within the month (SO-140: PO raised 20 Nov, built in November) |
| `late_cover_rate` | 0.25 | **fitted on October only**, refit on all closed months for live use | v3→v4: Nov predicted 46.7%→52.2% vs 54.0% |
| `age_bands` | 0–14, 15–29, 30–59, 60+ days | data | POs older than 60 days arrive slower (41% vs 72% within 30 days at a flat rate) |
| arrival rate per lane and band | fitted at `t` | censored exposure | domestic ≈0.046/day, import ≈0.036/day (ages 30+) |
| `vendor_shrink_k` | 10 | judgement | stops a vendor with 7 lines getting an extreme factor |
| vendor QC yield | fitted at `t` | passed / (passed + rejected) | 311 receipts had rejections |
| `qc_lag_days` | 2 | data | GRN→QC: median 2, max 3 days |
| `ready_buffer_days` | 1 | judgement | stock is start-of-day; a part must be in stores the day before |
| `backlog_first` | off | back-test | on: Brier 0.146, off: 0.124 (factory works the current plan first) |

Tried and dropped (write these up):
- Promised-date lateness. Promised dates are fiction.
- Kaplan–Meier lead curve from approval. The tail is too thin before 1 Nov, so 57-day-old POs got p≈0 but arrived on time 53% of the time.
- All-or-nothing lines. SO-144 could build exactly 160 of 200 hobs, and did; binary scored it 0.
- Build-date horizon for the month score.

## 5. Chase list

For each event `e`, value unlocked `ΔV(e) = Σ_{segments needing e} units × price × (1 − p_e) × Π_{other events} p`.
For "No PO yet", use `(1 − late_cover)` in place of `(1 − p_e)`. Rank by ΔV in rupees. Show the top items with an owner and one action:

| Situation | Action text | Owner |
|---|---|---|
| Approved PO, not arrived | "Chase {vendor} for PO-x ({parts}), needed by {date}" | PO `buyer_id` |
| Draft PO | "Approve PO-x" | Purchase head (people role) |
| No PO for shortfall | "Raise PO for {qty} {part} by {latest safe date}" | buyer who last bought that part, else Purchase head |
| Balance pending | "Chase balance {qty} on PO-x" | PO buyer |
| In quality check | "Clear QC on GRN-x" | IQC inspector |
| BOM pending | "Approve BOM for {fg}" | NPD head |

Latest safe date to raise a PO = deadline − qc lag − lane median lead.

**What-if:** an override sets one event to "arrives on date D". Then `p = 1` if `D + qc_lag ≤ deadline`, else 0. The response returns the score before and after and the ΔV. The same mechanism covers "part arrives" and "PO date moves".

## 6. Data rules (feeds 02_DATA_NOTES.md)

Each rule is applied in code and **shown in the app** (a "Data issues" panel with counts):

| ID | Problem | Rule |
|---|---|---|
| D1 | Inbox `value_at_risk` repeats on every part row: ₹179.7 Cr summed vs ₹34.8 Cr counted once | count once per (so, fg, build_date) |
| D2 | 5 exact duplicate PO lines (fan-out: 2,196 receipts became 2,203 in joins) | dedupe on `po_line_id` before any join |
| D3 | 44 exact duplicate build rows | **keep**: real batches (ledger 13,800 vs 13,603 matches; SO-101 on 15 Oct: 930 consumed = all 8 rows) |
| D4 | 3 approved parts never appear in snapshots (RM-BKP-60, RM-ICH-0001, RM-MTB-75) | stock = cumulative QC passed − BOM consumption. The inbox shows 0 usable on all 54 of their rows; on 28 rows our ledger covers the need |
| D5 | No snapshot on 1 Nov (2 Nov is after the cutoff) | ledger from 26 Oct |
| D6 | 5 cancelled orders; 3 December final-plan lines on them | exclude from the denominator, list them |
| D7 | SO-128 / CH-60-BB is in the plan with no sales-order line (no price) | price = that FG's median price, flagged "estimated price" |
| D8 | 346 empty gate dates (64–69% in Jul–Aug, 3–5% from Oct); 6 GRNs before gate | GRN is the arrival date |
| D9 | 24 receipts with no QC, all GRN 12–14 Dec | genuinely in QC, not missing |
| D10 | 7 lines over-received by 1 unit | accept |
| D11 | 2 orders due before they were created (SO-145, SO-184) | flag only |
| D12 | 1 phantom stock row: RM-TCH-0001 / SO-154 = 100 from 2 Nov, no receipt | keep the snapshot value, flag |
| D13 | Row counts: receipts 2,196 vs 2,205 in spec, QC 2,172 vs 2,181 | report |
| D14 | `qty_received` column is today's value | recompute from receipts as of `t` |
| D15 | Currency column | display only; `unit_price` is already in rupees |

## 7. Back-test (feeds 03_BACKTEST.md)

Method:
- Run as of `t`. Score that month's final plan.
- Actual = units built in the month per (so, fg), **capped at planned**. Extra and off-plan builds don't earn credit.
- Report qty share, value share, mean absolute error per (so, fg), Brier score, and a calibration table.

| Version | Change | Nov predicted (qty) | Nov actual | Brier |
|---|---|---|---|---|
| v1 | all-or-nothing lines, lead curve from approval, build-date deadline | 25.0% | 54.0% | — |
| v2 | arrival rate by PO age + partial credit per unit | 34.2% | 54.0% | 0.180 |
| v3 | month-end deadline, backlog off | 46.7% | 54.0% | 0.124 |
| **v4** | late cover fitted on **October only** | **52.2%** | **54.0%** | **0.123** |

v4 by value: 48.7% predicted vs 51.3% actual.

Calibration, v4, as of 1 Nov:

| Predicted band | 0–20% | 20–40% | 40–60% | 60–80% | 80–95% | 95–100% |
|---|---|---|---|---|---|---|
| Pairs | 5 | 18 | 11 | 7 | 12 | 4 |
| Predicted | 12% | 31% | 45% | 69% | 86% | 99% |
| Actual | 20% | 26% | 41% | 64% | 84% | 99% |

Second test, as of 1 Dec for 1–14 Dec (the only part of December with actuals): **predicted 34.6% vs actual 32.6%**, Brier 0.063.

Honest limits:
- No line capacity model.
- Lots on different POs are treated as independent.
- Re-pegging stock between orders is not modelled.
- `late_cover_rate` comes from one month.
- The October fit starts 5 Oct (first snapshot), so the 3 Oct lines are already in the past.

## 8. Acceptance tests (pytest, against the pack data)

1. Ledger: rebuild every snapshot from the previous one. Expect ≥ 13,800 / 13,807 exact matches.
2. No look-ahead: for `t = 2026-11-01`, no record used is dated ≥ `t`. Assert inside the loader.
3. Back-test as of 1 Nov: predicted qty share 0.522 ± 0.005; actual 0.540.
4. Back-test as of 1 Dec, plan until 14 Dec: 0.346 ± 0.005 vs 0.326.
5. Headline as of 15 Dec: value share 0.428 ± 0.005.
6. Rollups: Σ day expected = Σ order expected = month expected, to the rupee.
7. Same-truck rule: two parts on one PO with p = 0.5 give a segment probability of 0.5, not 0.25.
8. Partial credit: a synthetic FG with stock for 60 of 100 and no PO gives 60 + 40 × late_cover.
9. BOM pending gives 0. A cancelled order is excluded. An estimated price is flagged.
10. Inbox value at risk once per (so, fg, build_date) = ₹34.80 Cr total.
11. What-if: forcing an event to arrive in time raises expected value by exactly its ΔV. Reference: PO-4785 as of 15 Dec, December, ΔV = ₹11,535,512.25 = what-if delta.
12. Draft plan: `score_month('2027-01')` as of 15 Dec returns version `2027-01 draft v1`, status `draft`, value share 0.402 ± 0.005.

Note on "No PO yet" events: the key is `nopo:{so_id}:{parts joined by +}`, one event per distinct set of short parts. SO-128 / CH-60-BB shows up as 12 parts never ordered, consistent with it having no sales-order line (D7). The chase list shows it as "confirm this order exists", not as 12 POs to raise.
