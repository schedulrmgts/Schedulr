// Browser acceptance tests for Schedulr, following FRD Section 10.
// Requires Playwright (npm install playwright, then npx playwright install chromium).
// Run from the project folder:  node tests/acceptance.js
const { chromium, devices } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]) === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]));
  if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

const results = [];
async function check(id, name, fn) {
  try { await fn(); results.push([id, name, 'PASS', '']); }
  catch (e) { results.push([id, name, 'FAIL', e.message.split('\n')[0]]); }
}
function expect(cond, msg) { if (!cond) throw new Error(msg); }
const txt = (p, sel) => p.locator(sel).innerText();

async function freshPage(browser, opts) {
  const ctx = await browser.newContext({ ...opts, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL);
  return { ctx, page, errors };
}
// Switch pages the way a user does (changing the address hash), without reloading.
async function nav(page, route) {
  await page.evaluate((r) => { location.hash = '#/' + r; }, route);
  await page.waitForSelector(`#page-${route}:not([hidden])`);
}
async function addWeek(page, date, count, label = '') {
  await nav(page, 'record');
  await page.fill('#in-date', date);
  await page.fill('#in-count', String(count));
  await page.fill('#in-label', label);
  await page.click('#btn-save');
}
const rowCount = (page) => page.locator('#history-table tbody tr').count();
// The confirm dialog closes asynchronously, so wait for the table to reach the expected size.
async function waitRows(page, n) {
  try { await page.waitForFunction((k) => document.querySelectorAll('#history-table tbody tr').length === k, n, { timeout: 2000 }); }
  catch (e) { /* the assertion that follows reports the failure */ }
}
async function loadExample(page) {
  await nav(page, 'settings');
  await page.click('#btn-example');
  if (await page.locator('#confirm-dialog[open]').count()) await page.click('#confirm-ok');
  await waitRows(page, 8);
}
async function setMethod(page, m) {
  await nav(page, 'methods');
  await page.click(`.method-card[data-method="${m}"] .mc-select`);
}
// History cell, with the calculation columns switched on so column numbers are stable.
async function cell(page, row, col) {
  await nav(page, 'history');
  if (!(await page.isChecked('#toggle-detail'))) await page.check('#toggle-detail');
  return page.locator(`#history-table tbody tr:nth-child(${row}) td:nth-child(${col})`).innerText();
}
const METHOD_ROW = { naive: 1, ma: 2, wma: 3, es: 4 };
async function nextForecast(page, m) {
  await nav(page, 'methods');
  return page.locator(`#compare-table tbody tr:nth-child(${METHOD_ROW[m]}) td:nth-child(7)`).innerText();
}
async function plan(page) {
  await nav(page, 'home');
  return `${await txt(page, '#plan-hours')} hours · ${await txt(page, '#plan-shifts')} shifts · ${await txt(page, '#plan-cost')}`;
}

let URL;
async function suite(browser, label, opts) {
  const tag = (id) => `${id} [${label}]`;

  await check(tag('NAV'), 'Each page opens from the menu and from its own address', async () => {
    const { ctx, page } = await freshPage(browser, opts);
    expect(await page.locator('#home-empty').isVisible(), 'welcome screen not shown on first visit');
    for (const r of ['record', 'history', 'accuracy', 'methods', 'settings', 'home']) {
      await page.click(`.nav a[data-route="${r}"]`);
      await page.waitForSelector(`#page-${r}:not([hidden])`, { timeout: 2000 });
      expect(await page.locator('.page:not([hidden])').count() === 1, `more than one page visible on ${r}`);
      expect(await page.locator(`.nav a[data-route="${r}"]`).getAttribute('aria-current') === 'page', `${r} not highlighted in menu`);
    }
    await page.goto(URL + '#/settings');
    expect(await page.locator('#page-settings').isVisible(), 'direct link to #/settings failed');
    await ctx.close();
  });

  await check(tag('AC-1'), 'Entry and persistence', async () => {
    const { ctx, page } = await freshPage(browser, opts);
    // Entered out of order on purpose: the table must still be in date order.
    for (const [d, c] of [['2026-10-12', 3100], ['2026-09-21', 2900], ['2026-10-05', 3050], ['2026-09-28', 2950], ['2026-10-19', 3200]]) await addWeek(page, d, c);
    await setMethod(page, 'es');
    await page.fill('#p-alpha-num', '0.5');
    await nav(page, 'settings');
    await page.fill('#in-cph', '9');
    await page.close();
    const page2 = await ctx.newPage();
    await page2.goto(URL);
    expect(await rowCount(page2) === 5, 'expected 5 rows after reopening');
    const dates = await page2.locator('#history-table tbody tr td:nth-child(2)').allTextContents();
    expect(dates.join('|') === 'Sep 21, 2026|Sep 28, 2026|Oct 5, 2026|Oct 12, 2026|Oct 19, 2026', 'rows not in date order: ' + dates.join(', '));
    expect(await page2.isChecked('input[name=method][value=es]'), 'method not remembered');
    expect(await page2.inputValue('#p-alpha-num') === '0.5', 'alpha not remembered');
    expect(await page2.inputValue('#in-cph') === '9', 'setting not remembered');
    await ctx.close();
  });

  await check(tag('AC-2'), 'Validation', async () => {
    const { ctx, page } = await freshPage(browser, opts);
    await addWeek(page, '2026-09-07', 2800);
    for (const bad of ['-200', '', '2,500.5']) {
      await addWeek(page, '2026-09-14', bad);
      expect((await txt(page, '#err-count')).length > 0, `no inline message for "${bad}"`);
      expect(await rowCount(page) === 1, `"${bad}" was saved`);
    }
    await addWeek(page, '2026-09-07', 2900);
    expect((await txt(page, '#err-date')).includes('already recorded'), 'no duplicate-date message');
    expect(await rowCount(page) === 1, 'duplicate date was saved');
    await ctx.close();
  });

  const { ctx, page, errors } = await freshPage(browser, opts);
  await loadExample(page);

  await check(tag('AC-3'), 'Naive forecast', async () => {
    await setMethod(page, 'naive');
    expect(await nextForecast(page, 'naive') === '3,040.0', 'F(9) = ' + await nextForecast(page, 'naive'));
    expect(await cell(page, 8, 6) === '+80.0', 'error at period 8 = ' + await cell(page, 8, 6));
  });

  await check(tag('AC-4'), 'Moving Average', async () => {
    await setMethod(page, 'ma');
    expect(await cell(page, 4, 5) === '2,873.3', 'F(4) = ' + await cell(page, 4, 5));
    expect(await nextForecast(page, 'ma') === '3,026.7', 'F(9)');
    await nav(page, 'home');
    expect((await txt(page, '#home-forecast-line')).includes('3,026.7 customers'), 'home page does not show F(9)');
    for (const r of [1, 2, 3]) expect(await cell(page, r, 5) === '—', `period ${r} should have no forecast`);
  });

  await check(tag('AC-5'), 'Weighted Moving Average', async () => {
    await setMethod(page, 'wma');
    expect(await cell(page, 4, 5) === '2,880.0', 'F(4) = ' + await cell(page, 4, 5));
    expect(await nextForecast(page, 'wma') === '3,024.0', 'F(9)');
    // Weights that do not sum to 1 are rejected and the last valid result stays.
    await page.locator('.p-w').nth(0).fill('0.6');
    expect((await txt(page, '#err-params')).includes('add up to 1') || (await txt(page, '#err-params')).includes('sum to 1'), 'bad weights not rejected');
    expect(await nextForecast(page, 'wma') === '3,024.0', 'forecast changed with invalid weights');
    await page.locator('.p-w').nth(0).fill('0.5');
    expect((await txt(page, '#err-params')) === '', 'error did not clear for valid weights');
  });

  await check(tag('AC-6'), 'Exponential Smoothing', async () => {
    await setMethod(page, 'es');
    const f = [await cell(page, 2, 5), await cell(page, 3, 5), await cell(page, 4, 5)];
    expect(f.join('|') === '2,800.0|2,845.0|2,852.5', 'F(2..4) = ' + f.join(', '));
    expect(await nextForecast(page, 'es') === '2,983.1', 'F(9)');
  });

  await check(tag('AC-7'), 'Staffing plan', async () => {
    await setMethod(page, 'ma');
    const p = await plan(page);
    expect(p === '379 hours · 48 shifts · $6,443', 'plan = ' + p);
  });

  await check(tag('AC-8'), 'Tracking Signal (in control)', async () => {
    await nav(page, 'accuracy');
    expect(await txt(page, '#card-mad') === '80.7', 'MAD');
    expect(await txt(page, '#card-mape') === '2.66%', 'MAPE');
    expect(await txt(page, '#card-ts') === '3.35', 'TS');
    expect(await page.locator('#card-ts-wrap.ts-good').count() === 1, 'TS card not green');
    expect(await page.locator('#banner').isHidden(), 'banner should be hidden');
    await nav(page, 'home');
    expect((await txt(page, '#health')).includes('On track'), 'home health not "On track"');
    await nav(page, 'methods');
    const mse = await page.locator('#compare-table tbody tr:nth-child(2) td:nth-child(4)').innerText();
    expect(mse === '9,091.1', 'MSE = ' + mse);
  });

  await check(tag('AC-14'), 'Comparison table', async () => {
    await nav(page, 'methods');
    const mads = await page.locator('#compare-table tbody tr td:nth-child(3)').allInnerTexts();
    expect(mads.join('|') === '117.1|80.7|83.8|87.2', 'MADs = ' + mads.join(', '));
    expect(await page.locator('#compare-table tbody tr:nth-child(2) td:nth-child(3).best').count() === 1, 'MA MAD not highlighted');
    const esTs = page.locator('#compare-table tbody tr:nth-child(4) td:nth-child(6)');
    expect(await esTs.innerText() === '7.00' && (await esTs.getAttribute('class')).includes('red'), 'ES TS not 7.00 in red');
    expect((await txt(page, '#recommend')).includes('Moving Average'), 'recommendation does not name Moving Average');
  });

  await check(tag('AC-13'), 'Settings change', async () => {
    await nav(page, 'settings');
    await page.fill('#in-cph', '10');
    const p = await plan(page);
    await nav(page, 'settings');
    await page.fill('#in-cph', '8');
    expect(p === '303 hours · 38 shifts · $5,151', 'plan = ' + p);
  });

  await check(tag('AC-9'), 'Record actual and staffing gap', async () => {
    await page.evaluate(() => { window.__noReload = true; });
    await addWeek(page, '2026-11-02', 3600, 'Week 9');
    const saved = await txt(page, '#save-result');
    expect(saved.includes('understaffed by 71 hours ($1,207)'), 'record page confirmation = ' + saved);
    await nav(page, 'home');
    const msg = await txt(page, '#gap-message');
    expect(msg.includes('Week 9: understaffed by 71 hours ($1,207)'), 'message = ' + msg);
    expect(msg.includes('3,600 customers came in, which needed 450 staff hours. The forecast scheduled 379'), 'message = ' + msg);
    expect(await cell(page, 9, 6) === '+573.3', 'error = ' + await cell(page, 9, 6));
    expect(await nextForecast(page, 'ma') === '3,200.0', 'F(10)');
    const p = await plan(page);
    expect(p === '400 hours · 50 shifts · $6,800', 'plan = ' + p);
  });

  await check(tag('AC-10'), 'Control-limit flag', async () => {
    await nav(page, 'accuracy');
    expect(await txt(page, '#card-ts') === '5.18', 'TS = ' + await txt(page, '#card-ts'));
    expect((await txt(page, '#banner')).includes('period 9 (TS = 5.18)'), 'banner = ' + await txt(page, '#banner'));
    const red = await page.evaluate(() => Chart.getChart(document.getElementById('chart-ts')).data.datasets[1].pointBackgroundColor[8]);
    expect(red === '#c0392b', 'period 9 point not red');
    await nav(page, 'home');
    expect((await txt(page, '#health')).includes('running too low'), 'home health does not warn');
    await nav(page, 'history');
    expect(await page.locator('#history-table tbody tr:nth-child(9).out-row').count() === 1, 'row 9 not highlighted');
    await nav(page, 'settings');
    await page.fill('#in-limit', '10');
    await nav(page, 'accuracy');
    expect(await page.locator('#banner').isHidden(), 'banner still visible at ±10');
    expect(await page.locator('.out-row').count() === 0, 'rows still highlighted at ±10');
    expect(await page.evaluate(() => window.__noReload === true), 'page reloaded');
    await nav(page, 'settings');
    await page.fill('#in-limit', '4');
  });

  await check(tag('AC-11'), 'Overstaffed case', async () => {
    await nav(page, 'history');
    await page.click('#history-table tbody tr:nth-child(9) [data-del]');
    await page.click('#confirm-ok');
    await waitRows(page, 8);
    await addWeek(page, '2026-11-02', 2700, 'Week 9');
    await nav(page, 'home');
    const msg = await txt(page, '#gap-message');
    expect(msg.includes('overstaffed by 41 hours ($697)'), 'message = ' + msg);
    expect(msg.includes('2,700 customers came in, which needed 338'), 'message = ' + msg);
    expect(await nextForecast(page, 'ma') === '2,900.0', 'F(10)');
  });

  await check(tag('AC-12'), 'Instant comparison', async () => {
    await page.evaluate(() => { window.__noReload = true; });
    await setMethod(page, 'naive');
    const t0 = Date.now();
    await page.click('.method-card[data-method="es"] .mc-select');
    await page.fill('#p-alpha', '0.1');
    const low = await page.locator('#compare-table tbody tr:nth-child(4) td:nth-child(7)').innerText();
    await page.fill('#p-alpha', '0.9');
    const high = await page.locator('#compare-table tbody tr:nth-child(4) td:nth-child(7)').innerText();
    const ms = Date.now() - t0;
    expect(low !== high, 'forecast did not change with α');
    expect(ms < 1000, `took ${ms} ms`);
    expect(await page.evaluate(() => window.__noReload === true), 'page reloaded');
    await page.fill('#p-alpha', '0.3');
    await setMethod(page, 'ma');
  });

  await check(tag('AC-15'), 'Edit and delete', async () => {
    const before = await cell(page, 4, 5);
    const tsBefore = await cell(page, 9, 10);
    await page.click('#history-table tbody tr:nth-child(1) [data-edit]');
    await page.waitForSelector('#page-record:not([hidden])');
    expect(await page.inputValue('#in-count') === '2800', 'edit did not load the week into the form');
    await page.fill('#in-count', '2500');
    await page.click('#btn-save');
    expect(await cell(page, 1, 4) === '2,500', 'period 1 not updated');
    expect(await cell(page, 4, 5) !== before, 'F(4) did not change');
    expect(await cell(page, 9, 10) !== tsBefore, 'TS at period 9 did not change');
    await page.click('#history-table tbody tr:nth-child(1) [data-del]');
    await page.click('#confirm-ok');
    await waitRows(page, 8);
    expect(await rowCount(page) === 8, 'row not deleted');
    expect(await cell(page, 1, 1) === '1' && (await cell(page, 1, 2)) === 'Sep 14, 2026', 'periods not renumbered');
  });

  await check(tag('AC-16'), 'Export CSV (import is out of scope)', async () => {
    await nav(page, 'history');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export')]);
    const csv = fs.readFileSync(await dl.path(), 'utf8').trim().split(/\r?\n/);
    expect(csv[0].startsWith('period,date,label,customers,note'), 'header = ' + csv[0]);
    expect(csv.length === 9, `expected 8 data rows, got ${csv.length - 1}`);
    expect(csv[1].startsWith('1,2026-09-14,Week 2,2950'), 'first row = ' + csv[1]);
  });

  await check(tag('FR-14'), 'No sideways page scroll on any page; charts stack on narrow screens', async () => {
    for (const r of ['home', 'record', 'history', 'accuracy', 'methods', 'settings']) {
      await nav(page, r);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow <= 0, `${r} page scrolls sideways by ${overflow}px`);
    }
    await nav(page, 'accuracy');
    const [a, b] = await page.locator('.chart-panel').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
    expect(b > a, 'charts are not stacked');
  });

  await check(tag('AC-17'), 'Reset and empty state', async () => {
    await nav(page, 'settings');
    await page.click('#btn-reset');
    await page.click('#confirm-dialog button[value=cancel]');
    await page.waitForTimeout(200);
    expect(await rowCount(page) === 8, 'cancel still reset');
    await page.click('#btn-reset');
    await page.click('#confirm-ok');
    await waitRows(page, 0);
    expect(await rowCount(page) === 0, 'history not empty');
    await nav(page, 'home');
    expect(await page.locator('#home-empty').isVisible(), 'welcome screen not shown after reset');
    for (const [d, c] of [[null, null], ['2026-09-07', 2800], ['2026-09-14', 2950]]) {
      if (d) await addWeek(page, d, c);
      await nav(page, 'accuracy');
      expect(await page.locator('#ph-traffic').isVisible(), 'traffic placeholder missing');
      expect(await page.locator('#ph-ts').isVisible(), 'TS placeholder missing');
      for (const r of ['home', 'accuracy', 'methods', 'history']) {
        await nav(page, r);
        const body = await page.locator('body').innerText();
        expect(!/NaN|Infinity|undefined/.test(body), `NaN, Infinity or undefined on the ${r} page`);
      }
    }
  });

  await check(tag('JS'), 'No JavaScript errors during the run', async () => {
    expect(errors.length === 0, errors.join('; '));
  });
  await ctx.close();
}

(async () => {
  await new Promise((r) => server.listen(0, r));
  URL = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  await suite(browser, 'desktop', { viewport: { width: 1366, height: 900 } });
  await suite(browser, 'phone', { ...devices['iPhone 13'] });
  await browser.close();
  server.close();
  const w = Math.max(...results.map((r) => r[0].length));
  for (const [id, name, res, why] of results) console.log(`${res}  ${id.padEnd(w)}  ${name}${why ? '  — ' + why : ''}`);
  const failed = results.filter((r) => r[2] === 'FAIL').length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exitCode = failed ? 1 : 0;
})();
