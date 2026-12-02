# Schedulr — Step 3 Build Log

This log is the record for Step 3 of the project, "Ask AI to build the product or service." It covers what the development AI was given, how the build was split into stages, how each stage was tested, and where the product differs from the FRD.

- **Development AI:** Claude (Anthropic), model claude-opus-5-5
- **Build date:** 30 November 2026
- **Requirements used:** the Schedulr FRD exactly as drafted (revision 27), with two group scope decisions (below). The Step 2 review recommendations were **not** applied.

## 1. What the development AI was given

> Build Schedulr from the attached Functional Requirements Document, as written. Group decisions: keep the Weighted Moving Average; leave out CSV import (keep CSV export). Build it as a static website that can be published free on GitHub Pages or Vercel, with data saved in the browser as FRD §9 allows. Build in stages, test each main feature with the FRD's sample inputs, and explain how to run the product.

## 2. Build stages

| Stage | What was built | Files | How it was checked |
|---|---|---|---|
| 1 | Forecast and staffing engine: Naive, Moving Average, Weighted Moving Average, Exponential Smoothing; error, RSFE, MAD, MSE, MAPE, Tracking Signal; staff hours, shifts, labour cost, staffing gap | `forecast.js` | 15 unit tests (`tests/forecast.test.js`) against the FRD §10 numbers. All passed on the first run. |
| 2 | Data entry with validation, history list in date order, edit and delete, saving to the browser, method and staffing settings | `index.html`, `app.js` | Manual run in a browser, then AC-1, AC-2 and AC-15 |
| 3 | Dashboard: summary cards, staffing plan card, staffing gap message, out-of-control banner, two charts, method comparison table, history table, empty state, phone layout | `app.js`, `styles.css` | Screenshots on desktop and phone, then AC-3 to AC-14 and FR-14 |
| 4 | Example data set, CSV export, reset with confirmation, warning that clearing browser data erases history | `app.js` | AC-16 and AC-17 |

### Problems found and fixed during the build

| # | Problem seen | Cause | Fix |
|---|---|---|---|
| B-1 | Both charts were blank after loading the example data | The "not enough data" placeholder box ignored the `hidden` setting and covered the charts | Added a style rule so hidden elements are always hidden |
| B-2 | Dragging the n slider stopped after one step | The parameter controls were rebuilt on every change, which replaced the slider mid-drag | Only the weight boxes are rebuilt now; the slider stays in place |
| B-3 | In the error/Tracking Signal chart, the zero line for errors and the zero line for the Tracking Signal didn't line up | The two axes were scaled separately | Both axes are now centred on zero |
| B-4 | Two browser tests failed now and then after a Delete or Reset confirmation | The test checked the table before the confirm box had finished closing (a timing problem in the test, not in the app) | The test now waits for the table to update |

## 3. Test results (final run)

Command: `node tests/acceptance.js`. Every check ran on a desktop browser (1366 × 900) and an iPhone 13 screen size.

| ID | Criterion | Desktop | Phone |
|---|---|---|---|
| AC-1 | Entry and persistence (5 weeks entered out of order, page reopened) | PASS | PASS |
| AC-2 | Validation (−200, blank, 2,500.5, duplicate date) | PASS | PASS |
| AC-3 | Naive: F(9) = 3,040.0, error at period 8 = +80.0 | PASS | PASS |
| AC-4 | Moving Average: F(4) = 2,873.3, F(9) = 3,026.7 | PASS | PASS |
| AC-5 | Weighted Moving Average: F(4) = 2,880.0, F(9) = 3,024.0; weights that don't sum to 1 rejected | PASS | PASS |
| AC-6 | Exponential Smoothing: 2,800.0 / 2,845.0 / 2,852.5, F(9) = 2,983.1 | PASS | PASS |
| AC-7 | Plan: 379 hours · 48 shifts · $6,443 | PASS | PASS |
| AC-8 | MAD 80.7, MSE 9,091.1, MAPE 2.66%, TS 3.35 (green) | PASS | PASS |
| AC-9 | Week 9 = 3,600: understaffed 71 h ($1,207); next plan 400 h · 50 shifts · $6,800 | PASS | PASS |
| AC-10 | TS 5.18 flagged (banner, red point, highlighted row); clears at ±10 without a reload | PASS | PASS |
| AC-11 | Week 9 = 2,700: overstaffed 41 h ($697); next forecast 2,900.0 | PASS | PASS |
| AC-12 | Switching methods and dragging α updates everything in under 1 second, with no reload | PASS | PASS |
| AC-13 | 10 customers per staff-hour gives 303 h · 38 shifts · $5,151 | PASS | PASS |
| AC-14 | Comparison MAD 117.1 / 80.7 / 83.8 / 87.2; Moving Average highlighted; ES TS 7.00 in red | PASS | PASS |
| AC-15 | Editing period 1 changes downstream values; deleting a row renumbers the periods | PASS | PASS |
| AC-16 | CSV export (import was removed from scope; see §4) | PASS | PASS |
| AC-17 | Reset asks for confirmation; with 0–2 weeks, placeholders show and no NaN or Infinity appears | PASS | PASS |
| FR-14 | No sideways page scroll; charts stack on a phone | PASS | PASS |

**Result: 38 of 38 checks passed. The 15 maths unit tests also passed.** (This was the first build. See §7 for the re-test after the redesign.)

## 4. Where the product differs from the FRD (update the FRD to match)

The project rules say the final FRD must match the product, so make these changes to the FRD:

1. **CSV import removed** (group decision). In FR-12, delete "import a CSV to restore or seed the history". In §9 Format, delete the sentence about import validation. Change AC-16 to: "Export CSV downloads a file with one row per week and the columns period, date, label, customers, note, followed by the computed values."
2. **CSV export includes the computed values** after the five history columns (forecast, error, |error|, RSFE, MAD, Tracking Signal, hours scheduled, hours needed, gap in hours, gap in dollars). FR-12 asks for "the history and computed values", but §9 lists only the five history columns, so the FRD contradicts itself here. Update §9 to match.

## 5. Decisions the development AI had to make where the FRD was silent

These are worth confirming as a group and adding to the FRD.

| Topic | What the FRD says | What was built |
|---|---|---|
| Weighted Moving Average n range | No range is given | 2 to 8, the same as the Moving Average. When n changes, the weights reset to equal (1/n each), so the set is always valid. |
| Weights being typed that don't sum to 1 | Must be rejected | A red message appears, and the results keep using the last valid weights until the set sums to 1 again |
| Number of decimals for TS and MAPE | §6 says one decimal for display, but AC-8 and AC-10 show 3.35, 5.18 and 2.66% | Two decimals for the Tracking Signal and MAPE; one decimal for everything else |
| "Best value per column" in the comparison table | Not defined | The lowest MAD, MSE and MAPE, and the Tracking Signal closest to zero, are highlighted. A Tracking Signal outside the limit is shown in red. Forecasts and staff hours are not highlighted. |
| Staffing gap message when there is no week label | Example shows "Week 9:" | Uses the label if there is one, otherwise "Period n" |
| Load example data | Not described in detail | Asks before replacing existing data, and restores the default method and settings so the AC numbers match |
| Delete a row | No confirmation required | Asks for confirmation (to prevent accidental deletes) |
| Example data dates | Not given | Mondays from 7 September 2026 to 26 October 2026, labelled Week 1 to Week 8 |

## 6. Known issues built exactly as the FRD states (for the Step 4 reviewer)

These were raised in the Step 2 review but left unchanged, as the group chose. An independent reviewer may report them in Step 4.

- **Labour cost uses hours, not shifts.** 379 hours rounds up to 48 eight-hour shifts, which is 384 paid hours, but cost is shown as 379 × $17 = $6,443.
- **The default date is the Monday of the current week.** Because the manager records last week's count, they usually have to change the date before saving.
- **"Hours scheduled" is what the selected method would have recommended**, not what the manager actually scheduled. Switching methods changes past weeks' scheduled hours and gaps.
- **The out-of-control banner names the most recent breach**, even if the current Tracking Signal is back inside the limit.
- **The hourly wage minimum is $10.** Alberta's general minimum wage is $15/hour.

## 7. Change 2 — Multi-page redesign (2 December 2026)

**Why:** Group feedback after trying the first build: "The website currently has an information overload as everything is on the first page and there are no other pages. Make everything easier to read, such as the forecasting methods and where you input data. Overall, make it more user friendly."

**Instruction given to the development AI:** Split the single page into several pages. Make the forecasting methods, data entry and results easier to read, and make the tool more user-friendly overall. Don't change any calculations.

**What changed**

| Area | Before | After |
|---|---|---|
| Structure | Everything on one long page | Six pages with a menu: Home, Record, History, Accuracy, Methods, Settings. On phones the menu sits at the bottom of the screen like an app. Each page has its own address, so the Back button works. |
| First visit | Empty dashboard with "—" everywhere | A welcome screen explaining the tool in three steps, with a "Try it with example data" button |
| Home | Five cards, two charts and tables at once | Only what the manager needs each week: next week's plan in large numbers, how last week went, and an "is the forecast on track?" check in plain words |
| Data entry | Four small fields squeezed beside the settings | Its own page with one field per line, help text under each, optional fields grouped separately, and a confirmation after saving that shows the result and the new plan |
| Methods | A drop-down list and bare parameter boxes | Four method cards explaining what each one does and when it works best, with that method's settings explained inside its card, plus a comparison table and a plain-language recommendation with a "Use this method" button |
| Accuracy | Abbreviations only (MAD, MAPE, TS) | Each measure explained in a sentence ("On average, the forecast was off by this many customers a week"), with a short "how to read this chart" note above each chart |
| History | 14 columns at once | Simple view by default (week, customers, forecast, error, staffing gap); "Show calculation columns" reveals the rest. A colour legend was added. |
| Settings | Four unlabelled number boxes | Each setting has a description and a unit (customers, hours, $ per hour). Load example, export and reset sit together under "Your data". |

**Calculations:** `forecast.js` was not changed. All 15 maths unit tests still pass.

**Re-test:** `tests/acceptance.js` was updated to move between pages the way a user does. A navigation check was added (every menu link opens the right page; direct links work), and the no-sideways-scroll check now covers every page. **Result: 40 of 40 checks passed (desktop and phone).**

**FRD updates needed to match the product**

- **§7 Dashboard/Visualization Requirements:** replace the single-page layout description with the six pages above. Each element stays the same but moves to a page: the summary cards are split between Home (next-week forecast and staffing plan) and Accuracy (MAD, MAPE, Tracking Signal); the gap message is on Home and on the Record confirmation; the out-of-control banner and both charts are on Accuracy; the comparison table is on Methods; the history table is on History.
- **§8 User Workflow:** the steps now name pages, e.g. "Record: open the Record page…", "Review: Home shows…", "Compare: open the Methods page…".
- **§7 Responsiveness:** on phones the menu moves to the bottom of the screen.
- **§1 or §3 (optional):** the six pages can serve as the "main modules" the project requirements ask for.
