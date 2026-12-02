# Schedulr

Schedulr is a single-page web app for a retail store manager. You record each week's customer count, and it does three things:

- forecasts next week's traffic (Naive, Moving Average, Weighted Moving Average or Exponential Smoothing);
- turns that forecast into staff hours, shifts and labour cost;
- tracks forecast error and the Tracking Signal, so you can see whether last week was over- or understaffed and whether the method is drifting.

Built for the MGTS352 group project from the Schedulr Functional Requirements Document (FRD).

## Files

| File | What it does |
|---|---|
| `index.html` | The page layout |
| `styles.css` | Styling and the phone layout |
| `forecast.js` | All the maths: forecasting methods, MAD/MSE/MAPE, Tracking Signal and staffing (FRD §4 and §6) |
| `app.js` | Page navigation, data entry, saving to the browser, the dashboard, the charts and CSV export |
| `vendor/chart.umd.min.js` | Chart.js 4.4.1, included locally so the site needs no outside connection |
| `tests/forecast.test.js` | Unit tests for the maths, using the FRD example data |
| `tests/acceptance.js` | Browser tests for every acceptance criterion, run on a desktop and a phone screen size |

There is no server code and no database. Data is saved in the browser's local storage (FRD §9), so the site can be hosted free as a static site on GitHub Pages or Vercel.

## How to run it on your computer

**Option 1: just open it.** Double-click `index.html`. It opens in your browser and works fully, including saving.

**Option 2: run a local web server.** This is closer to how it behaves once published. From this folder, run one of these:

```
python -m http.server 8000      # then open http://localhost:8000
npx serve .                     # then open the address it prints
```

## The pages

| Page | What it's for |
|---|---|
| **Home** | Next week's staffing plan (staff hours, shifts, labour cost), how last week went, and whether the forecast is on track. New visitors see a short welcome with a "Try it with example data" button. |
| **Record** | Enter one week's customer count. After saving, it shows whether that week was over- or understaffed and next week's updated plan. |
| **History** | Every recorded week, with edit and delete buttons. Tick "Show calculation columns" to see \|Error\|, RSFE, MAD, Tracking Signal and hours. Export CSV is here too. |
| **Accuracy** | MAD, MAPE and Tracking Signal explained in plain words, plus the two charts. |
| **Methods** | Choose Naive, Moving Average, Weighted Moving Average or Exponential Smoothing, adjust its settings, and compare all four. It also recommends the most accurate one. |
| **Settings** | Customers per staff-hour, shift length, hourly wage and the Tracking Signal warning limit. Also load example data, export, or reset. |

Each page has its own address (for example `index.html#/methods`), so the browser's Back button works and you can link straight to a page.

## How to use it (the demo workflow)

1. On the Home page, press **Try it with example data**. This loads 8 weeks of customer counts: 2,800, 2,950, 2,870, 3,010, 2,920, 3,080, 2,960 and 3,040.
2. Home shows the plan for next week: **379 staff hours · 48 shifts · $6,443** (3-week Moving Average, 8 customers per staff-hour, 8-hour shifts, $17/hour).
3. Go to **Record**. Set the date to **2026-11-02**, the label to **Week 9** and the count to **3600**, then press **Save week**.
4. The confirmation reads **"Week 9: understaffed by 71 hours ($1,207)"**, and next week's plan becomes **400 hours · 50 shifts · $6,800**.
5. Back on **Home**, the forecast check says **"Forecasts are running too low"**. On **Accuracy**, the Tracking Signal shows **5.18** in red with a warning banner.
6. Open **Methods** to compare the four methods and switch between them. Everything updates instantly.

## Running the tests

```
node tests/forecast.test.js       # maths only, needs nothing installed
npm install playwright            # one time, for the browser tests
npx playwright install chromium   # one time
node tests/acceptance.js          # opens a hidden browser and checks AC-1 to AC-17
```

## Publishing (Step 5)

Because Schedulr is a static site, upload these files to a GitHub repository and turn on GitHub Pages (Settings → Pages → Deploy from branch → `main` / root). You can also import the repository into Vercel with no build settings. No accounts, keys or database are needed.
