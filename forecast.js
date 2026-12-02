/*
 * Schedulr forecast and staffing engine (FRD Sections 4 and 6).
 * Pure functions with no DOM access, so they can be unit-tested in Node
 * and reused by the browser app.
 */
(function (root) {
  'use strict';

  const METHODS = {
    naive: { name: 'Naive' },
    ma: { name: 'Moving Average' },
    wma: { name: 'Weighted Moving Average' },
    es: { name: 'Exponential Smoothing' },
  };

  const DEFAULT_PARAMS = {
    naive: {},
    ma: { n: 3 },
    wma: { n: 3, weights: [0.5, 0.3, 0.2] }, // newest first
    es: { alpha: 0.3 },
  };

  const LIMITS = {
    n: { min: 2, max: 8 },
    alpha: { min: 0.05, max: 0.95 },
    weightTolerance: 0.001,
  };

  /** Validate method parameters. Returns an error message, or null when valid. */
  function validateParams(method, p) {
    if (method === 'ma' || method === 'wma') {
      if (!Number.isInteger(p.n) || p.n < LIMITS.n.min || p.n > LIMITS.n.max) {
        return `n must be a whole number from ${LIMITS.n.min} to ${LIMITS.n.max}.`;
      }
    }
    if (method === 'wma') {
      if (!Array.isArray(p.weights) || p.weights.length !== p.n) {
        return `Enter exactly ${p.n} weights.`;
      }
      if (p.weights.some((w) => typeof w !== 'number' || !isFinite(w) || w < 0)) {
        return 'Weights must be numbers of 0 or more.';
      }
      const sum = p.weights.reduce((a, b) => a + b, 0);
      if (Math.abs(sum - 1) > LIMITS.weightTolerance) {
        return `Weights must sum to 1 (currently ${sum.toFixed(3)}).`;
      }
    }
    if (method === 'es') {
      if (typeof p.alpha !== 'number' || !(p.alpha >= LIMITS.alpha.min && p.alpha <= LIMITS.alpha.max)) {
        return `α must be from ${LIMITS.alpha.min} to ${LIMITS.alpha.max}.`;
      }
    }
    return null;
  }

  /**
   * One-step-ahead forecasts.
   * A = actuals for periods 1..n (array index 0..n-1).
   * Returns F of length n+1: F[i] is the forecast for period i+1, or null when the
   * method does not yet have enough data. F[n] is next week's forecast.
   */
  function forecastSeries(A, method, p) {
    const n = A.length;
    const F = new Array(n + 1).fill(null);
    if (n === 0) return F;
    switch (method) {
      case 'naive':
        for (let i = 1; i <= n; i++) F[i] = A[i - 1];
        break;
      case 'ma':
        for (let i = p.n; i <= n; i++) {
          let s = 0;
          for (let k = i - p.n; k < i; k++) s += A[k];
          F[i] = s / p.n;
        }
        break;
      case 'wma':
        for (let i = p.n; i <= n; i++) {
          let s = 0;
          for (let k = 0; k < p.n; k++) s += p.weights[k] * A[i - 1 - k]; // weights[0] = newest
          F[i] = s;
        }
        break;
      case 'es':
        // Initial forecast F(2) = A(1); F(t+1) = α·A(t) + (1−α)·F(t)
        if (n >= 1) F[1] = A[0];
        for (let i = 2; i <= n; i++) F[i] = p.alpha * A[i - 1] + (1 - p.alpha) * F[i - 1];
        break;
      default:
        throw new Error('Unknown method ' + method);
    }
    return F;
  }

  /** Ceiling that ignores floating-point noise (e.g. 400.0000000001 → 400). */
  function ceilSafe(x) {
    return Math.ceil(Math.round(x * 1e6) / 1e6);
  }

  /** FRD §6 staffing formulas for one forecast or actual value. */
  function staffing(value, s) {
    const hours = ceilSafe(value / s.customersPerHour);
    const shifts = ceilSafe(hours / s.shiftLength);
    const cost = hours * s.wage;
    return { hours, shifts, cost };
  }

  function hoursNeeded(actual, s) {
    return ceilSafe(actual / s.customersPerHour);
  }

  /**
   * Full analysis for one method: per-period rows plus summary metrics.
   * Every value is recomputed from period 1 (FRD §6 rounding rule).
   */
  function analyse(A, method, p, settings) {
    const F = forecastSeries(A, method, p);
    const rows = [];
    let rsfe = 0, sumAbs = 0, sumSq = 0, N = 0, sumPct = 0, Npct = 0;
    for (let i = 0; i < A.length; i++) {
      const row = { period: i + 1, actual: A[i], forecast: F[i] };
      if (F[i] !== null) {
        const e = A[i] - F[i];
        N += 1;
        rsfe += e;
        sumAbs += Math.abs(e);
        sumSq += e * e;
        if (A[i] !== 0) { sumPct += Math.abs(e) / A[i]; Npct += 1; }
        const mad = sumAbs / N;
        row.error = e;
        row.absError = Math.abs(e);
        row.rsfe = rsfe;
        row.mad = mad;
        row.ts = mad === 0 ? null : rsfe / mad;
        row.outOfControl = row.ts !== null && Math.abs(row.ts) > settings.tsLimit;
        row.hoursScheduled = staffing(F[i], settings).hours;
        row.hoursNeeded = hoursNeeded(A[i], settings);
        row.gap = row.hoursNeeded - row.hoursScheduled; // + understaffed, − overstaffed
        row.gapCost = row.gap * settings.wage;
      }
      rows.push(row);
    }
    const last = [...rows].reverse().find((r) => r.forecast !== null);
    const next = F[A.length];
    return {
      method,
      params: p,
      forecasts: F,
      rows,
      count: N,
      mad: N ? sumAbs / N : null,
      mse: N ? sumSq / N : null,
      mape: Npct ? (sumPct / Npct) * 100 : null,
      ts: last ? last.ts : null,
      tsOut: last ? last.outOfControl : false,
      next,
      plan: next !== null ? staffing(next, settings) : null,
    };
  }

  const api = { METHODS, DEFAULT_PARAMS, LIMITS, validateParams, forecastSeries, staffing, hoursNeeded, analyse, ceilSafe };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Forecast = api;
})(typeof window !== 'undefined' ? window : globalThis);
