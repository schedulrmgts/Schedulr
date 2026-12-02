// Unit tests for the forecast engine, using the FRD Section 10 example data.
// Run with:  node tests/forecast.test.js
const assert = require('assert');
const F = require('../forecast.js');

const A = [2800, 2950, 2870, 3010, 2920, 3080, 2960, 3040];
const S = { customersPerHour: 8, shiftLength: 8, wage: 17, tsLimit: 4 };
const P = F.DEFAULT_PARAMS;
const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;
let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('PASS', name); }
  catch (e) { console.log('FAIL', name, '\n   ', e.message); process.exitCode = 1; }
}

test('AC-3 Naive: F(9) = 3,040.0, error at period 8 = +80.0', () => {
  const a = F.analyse(A, 'naive', P.naive, S);
  assert.strictEqual(a.next, 3040);
  assert.strictEqual(a.rows[7].error, 80);
});

test('AC-4 Moving Average n=3: F(4) = 2,873.3, F(9) = 3,026.7, periods 1-3 blank', () => {
  const a = F.analyse(A, 'ma', P.ma, S);
  assert.strictEqual(r1(a.forecasts[3]), 2873.3);
  assert.strictEqual(r1(a.next), 3026.7);
  assert.strictEqual(r2(a.next), 3026.67);
  assert.deepStrictEqual(a.forecasts.slice(0, 3), [null, null, null]);
});

test('AC-5 WMA 0.5/0.3/0.2: F(4) = 2,880.0, F(9) = 3,024.0', () => {
  const a = F.analyse(A, 'wma', P.wma, S);
  assert.strictEqual(r1(a.forecasts[3]), 2880.0);
  assert.strictEqual(r1(a.next), 3024.0);
});

test('AC-6 ES α=0.3: F(2)=2,800.0, F(3)=2,845.0, F(4)=2,852.5, F(9)=2,983.1', () => {
  const a = F.analyse(A, 'es', P.es, S);
  assert.deepStrictEqual(a.forecasts.slice(1, 4).map(r1), [2800.0, 2845.0, 2852.5]);
  assert.strictEqual(r1(a.next), 2983.1);
});

test('AC-7 Staffing plan: 379 hours, 48 shifts, $6,443', () => {
  const a = F.analyse(A, 'ma', P.ma, S);
  assert.deepStrictEqual(a.plan, { hours: 379, shifts: 48, cost: 6443 });
});

test('AC-8 MA metrics: MAD 80.7, MSE 9,091.1, MAPE 2.66%, TS 3.35 (in control)', () => {
  const a = F.analyse(A, 'ma', P.ma, S);
  assert.strictEqual(r1(a.mad), 80.7);
  assert.strictEqual(r1(a.mse), 9091.1);
  assert.strictEqual(r2(a.mape), 2.66);
  assert.strictEqual(r2(a.ts), 3.35);
  assert.strictEqual(a.tsOut, false);
});

test('AC-9 Week 9 = 3,600: error +573.3, understaffed 71 h ($1,207), next 3,200 → 400 h / 50 shifts / $6,800', () => {
  const a = F.analyse([...A, 3600], 'ma', P.ma, S);
  const w9 = a.rows[8];
  assert.strictEqual(r1(w9.error), 573.3);
  assert.strictEqual(w9.hoursNeeded, 450);
  assert.strictEqual(w9.hoursScheduled, 379);
  assert.strictEqual(w9.gap, 71);
  assert.strictEqual(w9.gapCost, 1207);
  assert.strictEqual(a.next, 3200);
  assert.deepStrictEqual(a.plan, { hours: 400, shifts: 50, cost: 6800 });
});

test('AC-10 TS = 5.18 at period 9, out of control at ±4, back in control at ±10', () => {
  const a = F.analyse([...A, 3600], 'ma', P.ma, S);
  assert.strictEqual(r2(a.ts), 5.18);
  assert.strictEqual(a.tsOut, true);
  const b = F.analyse([...A, 3600], 'ma', P.ma, { ...S, tsLimit: 10 });
  assert.strictEqual(b.tsOut, false);
});

test('AC-11 Week 9 = 2,700: overstaffed 41 h ($697), next = 2,900.0', () => {
  const a = F.analyse([...A, 2700], 'ma', P.ma, S);
  const w9 = a.rows[8];
  assert.strictEqual(w9.hoursNeeded, 338);
  assert.strictEqual(w9.gap, -41);
  assert.strictEqual(w9.gapCost, -697);
  assert.strictEqual(a.next, 2900);
});

test('AC-13 Customers per staff-hour 10: 303 hours, 38 shifts, $5,151', () => {
  const a = F.analyse(A, 'ma', P.ma, { ...S, customersPerHour: 10 });
  assert.deepStrictEqual(a.plan, { hours: 303, shifts: 38, cost: 5151 });
});

test('AC-14 Comparison MAD: Naive 117.1, MA 80.7, WMA 83.8, ES 87.2; ES TS 7.0 out of control', () => {
  const mads = ['naive', 'ma', 'wma', 'es'].map((m) => r1(F.analyse(A, m, P[m], S).mad));
  assert.deepStrictEqual(mads, [117.1, 80.7, 83.8, 87.2]);
  const es = F.analyse(A, 'es', P.es, S);
  assert.strictEqual(r1(es.ts), 7.0);
  assert.strictEqual(es.tsOut, true);
});

test('AC-17 Empty / short data: no NaN or Infinity anywhere', () => {
  for (const data of [[], [2800], [2800, 2950], [2800, 2950, 2870]]) {
    for (const m of ['naive', 'ma', 'wma', 'es']) {
      const a = F.analyse(data, m, P[m], S);
      const json = JSON.stringify(a, (k, v) => (typeof v === 'number' && !isFinite(v) ? 'BAD' : v));
      assert.ok(!json.includes('BAD'), `${m} with ${data.length} obs produced NaN/Infinity`);
    }
  }
});

test('MAPE skips periods where actual = 0', () => {
  const a = F.analyse([100, 0, 100], 'naive', {}, S);
  assert.ok(isFinite(a.mape));
});

test('Parameter validation rejects bad weights and out-of-range values', () => {
  assert.ok(F.validateParams('wma', { n: 3, weights: [0.5, 0.3, 0.3] }));
  assert.ok(F.validateParams('wma', { n: 3, weights: [0.5, 0.5] }));
  assert.strictEqual(F.validateParams('wma', { n: 3, weights: [0.5, 0.3, 0.2] }), null);
  assert.ok(F.validateParams('ma', { n: 9 }));
  assert.ok(F.validateParams('es', { alpha: 0.99 }));
  assert.strictEqual(F.validateParams('es', { alpha: 0.05 }), null);
});

test('No floating-point overshoot in ceilings (3,200 / 8 = exactly 400)', () => {
  assert.strictEqual(F.staffing(3200.0000000001, S).hours, 400);
});

console.log(`\n${passed} tests passed`);
