/*
 * Schedulr browser app: pages, data entry, storage and dashboard (FRD Sections 3, 5, 7, 8, 9).
 * All maths lives in forecast.js; this file only handles state and the page.
 */
(function () {
  'use strict';
  const FC = window.Forecast;
  const STORAGE_KEY = 'schedulr.v1';
  const METHOD_KEYS = ['naive', 'ma', 'wma', 'es'];
  const ROUTES = {
    home: 'Home', record: 'Record a week', history: 'History',
    accuracy: 'Accuracy', methods: 'Methods', settings: 'Settings',
  };

  const DEFAULT_SETTINGS = { customersPerHour: 8, shiftLength: 8, wage: 17, tsLimit: 4 };
  const SETTING_RULES = {
    customersPerHour: { min: 1, max: 50, label: 'Customers per staff-hour', input: 'in-cph', err: 'err-cph' },
    shiftLength: { min: 2, max: 12, label: 'Shift length', input: 'in-shift', err: 'err-shift' },
    wage: { min: 10, max: 100, label: 'Hourly wage', input: 'in-wage', err: 'err-wage' },
    tsLimit: { min: 1, max: 10, label: 'Warning limit', input: 'in-limit', err: 'err-limit' },
  };

  // Built-in example data set (FRD §10): 8 Monday-start weeks.
  const EXAMPLE = [2800, 2950, 2870, 3010, 2920, 3080, 2960, 3040].map((c, i) => ({
    date: isoDate(addDays(new Date(2026, 8, 7), 7 * i)), // Mon 7 Sep 2026 onward
    label: 'Week ' + (i + 1),
    customers: c,
    note: '',
  }));

  const clone = (o) => JSON.parse(JSON.stringify(o));
  function defaultState() {
    return { observations: [], method: 'ma', params: clone(FC.DEFAULT_PARAMS), settings: { ...DEFAULT_SETTINGS } };
  }

  // ---------- Dates and formatting ----------
  function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function isoDate(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function parseIso(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); }
  function mondayOfThisWeek() {
    const d = new Date();
    return isoDate(addDays(d, -((d.getDay() + 6) % 7)));
  }
  function prettyDate(iso) {
    return parseIso(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' });
  }
  function shortDate(iso) {
    return parseIso(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });
  }
  const nf0 = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat('en-CA', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const nf2 = new Intl.NumberFormat('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmt0 = (x) => (x === null || x === undefined ? '—' : nf0.format(x));
  const fmt1 = (x) => (x === null || x === undefined ? '—' : nf1.format(x));
  const fmt2 = (x) => (x === null || x === undefined ? '—' : nf2.format(x));
  const signed1 = (x) => (x === null || x === undefined ? '—' : (x > 0 ? '+' : '') + nf1.format(x));
  const trimNum = (x) => String(+(+x).toFixed(2));
  function money(x) {
    if (x === null || x === undefined) return '—';
    const abs = Math.abs(x);
    const s = Number.isInteger(Math.round(abs * 100) / 100) ? nf0.format(abs) : nf2.format(abs);
    return (x < 0 ? '−$' : '$') + s;
  }
  function paramText(method, p) {
    if (method === 'ma') return `last ${p.n} weeks`;
    if (method === 'wma') return `last ${p.n} weeks; weights ${p.weights.map((w) => +w.toFixed(4)).join(' / ')}`;
    if (method === 'es') return `α = ${+p.alpha.toFixed(2)}`;
    return 'none';
  }
  function methodLabel(method, p) {
    const name = FC.METHODS[method].name;
    if (method === 'ma' || method === 'wma') return `${name} (n = ${p.n})`;
    if (method === 'es') return `${name} (α = ${+p.alpha.toFixed(2)})`;
    return name;
  }
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- Storage (FRD §9) ----------
  let storageOK = true;
  function loadState() {
    const fresh = defaultState();
    let raw = null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch (e) { storageOK = false; return fresh; }
    if (!raw) return fresh;
    try {
      const s = JSON.parse(raw);
      const out = defaultState();
      if (Array.isArray(s.observations)) {
        out.observations = s.observations
          .filter((o) => o && /^\d{4}-\d{2}-\d{2}$/.test(o.date) && Number.isInteger(o.customers))
          .map((o) => ({ date: o.date, label: String(o.label || '').slice(0, 40), customers: o.customers, note: String(o.note || '').slice(0, 200) }));
        out.observations.sort((a, b) => a.date.localeCompare(b.date));
      }
      if (METHOD_KEYS.includes(s.method)) out.method = s.method;
      for (const m of METHOD_KEYS) {
        if (s.params && s.params[m] && FC.validateParams(m, s.params[m]) === null) out.params[m] = s.params[m];
      }
      for (const k of Object.keys(SETTING_RULES)) {
        const v = s.settings && s.settings[k];
        if (typeof v === 'number' && v >= SETTING_RULES[k].min && v <= SETTING_RULES[k].max) out.settings[k] = v;
      }
      return out;
    } catch (e) {
      return fresh;
    }
  }
  function persist(s) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); return true; }
    catch (e) { storageOK = false; return false; }
  }

  let state = loadState();
  let editingDate = null; // original date of the row being edited
  let lastSaved = null;   // { date, wasEditing } for the confirmation panel on the Record page

  /** Atomic change: apply to a copy, save it, then make it current and redraw. */
  function commit(mutator) {
    const next = clone(state);
    mutator(next);
    if (!persist(next)) showStorageWarning();
    state = next;
    render();
  }
  function showStorageWarning() {
    const el = $('storage-note');
    el.textContent = 'Warning: this browser is not letting Schedulr save. Your changes will be lost when you close the page, so use Export CSV to keep a copy.';
    el.style.color = 'var(--bad)';
  }

  // ---------- Helpers ----------
  const $ = (id) => document.getElementById(id);
  function setErr(id, msg, inputId) {
    $(id).textContent = msg || '';
    if (inputId) $(inputId).classList.toggle('invalid', !!msg);
  }
  function weekName(i) {
    const o = state.observations[i];
    return o && o.label ? o.label : `Week of ${shortDate(o.date)}`;
  }

  // ---------- Pages (hash routing so each page has its own address) ----------
  function currentRoute() {
    const r = (location.hash || '').replace(/^#\/?/, '');
    return ROUTES[r] ? r : 'home';
  }
  function showRoute() {
    const route = currentRoute();
    document.querySelectorAll('.page').forEach((p) => { p.hidden = p.dataset.page !== route; });
    document.querySelectorAll('.nav a').forEach((a) => {
      if (a.dataset.route === route) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    document.title = route === 'home' ? 'Schedulr' : `${ROUTES[route]} · Schedulr`;
    if (route !== 'record') $('save-result').hidden = true;
    if (route === 'accuracy') {
      // Charts drawn while their page was hidden need their size recalculated.
      requestAnimationFrame(() => { if (trafficChart) trafficChart.resize(); if (tsChart) tsChart.resize(); });
    }
    window.scrollTo(0, 0);
  }
  function go(route) {
    if (currentRoute() === route) showRoute();
    else location.hash = '#/' + route;
  }

  // ---------- Record page (FR-1, FR-3, §5) ----------
  function resetForm() {
    editingDate = null;
    $('entry-form').classList.remove('editing');
    $('edit-flag').hidden = true;
    $('btn-save').textContent = 'Save week';
    $('btn-cancel-edit').hidden = true;
    $('in-date').value = mondayOfThisWeek();
    $('in-count').value = '';
    $('in-label').value = '';
    $('in-note').value = '';
    ['err-date', 'err-count', 'err-label', 'err-note'].forEach((e) => setErr(e, ''));
    ['in-date', 'in-count', 'in-label', 'in-note'].forEach((i) => $(i).classList.remove('invalid'));
  }

  function parseCount(raw) {
    const s = String(raw).trim().replace(/[,\s]/g, '');
    if (s === '') return { error: 'Enter the number of customers.' };
    if (!/^-?\d+(\.\d+)?$/.test(s)) return { error: 'Enter a whole number, like 3040.' };
    const v = Number(s);
    if (!Number.isInteger(v)) return { error: 'Customers must be a whole number (no decimals).' };
    if (v < 0 || v > 1000000) return { error: 'Customers must be between 0 and 1,000,000.' };
    return { value: v };
  }

  function onSubmit(ev) {
    ev.preventDefault();
    const date = $('in-date').value;
    const label = $('in-label').value.trim();
    const note = $('in-note').value.trim();
    const count = parseCount($('in-count').value);
    let ok = true;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { setErr('err-date', 'Choose the date the week started.', 'in-date'); ok = false; }
    else if (state.observations.some((o) => o.date === date && o.date !== editingDate)) {
      setErr('err-date', `The week of ${prettyDate(date)} is already recorded. To change it, use Edit on the History page.`, 'in-date'); ok = false;
    } else setErr('err-date', '', 'in-date');

    if (count.error) { setErr('err-count', count.error, 'in-count'); ok = false; } else setErr('err-count', '', 'in-count');
    if (label.length > 40) { setErr('err-label', 'Keep the label to 40 characters or fewer.', 'in-label'); ok = false; } else setErr('err-label', '', 'in-label');
    if (note.length > 200) { setErr('err-note', 'Keep the note to 200 characters or fewer.', 'in-note'); ok = false; } else setErr('err-note', '', 'in-note');

    const status = $('form-status');
    if (!ok) {
      status.textContent = 'Not saved. Please fix the highlighted fields.';
      status.classList.add('error');
      $('save-result').hidden = true;
      return;
    }
    status.textContent = '';
    status.classList.remove('error');

    const record = { date, label, customers: count.value, note };
    const wasEditing = editingDate;
    lastSaved = { date, wasEditing: !!wasEditing };
    commit((s) => {
      if (wasEditing) s.observations = s.observations.filter((o) => o.date !== wasEditing);
      s.observations.push(record);
      s.observations.sort((a, b) => a.date.localeCompare(b.date));
    });
    resetForm();
    // On narrow screens the confirmation sits below the form, so bring it into view.
    if (window.innerWidth < 980) $('save-result').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function startEdit(date) {
    const o = state.observations.find((x) => x.date === date);
    if (!o) return;
    go('record');
    resetForm();
    editingDate = date;
    $('entry-form').classList.add('editing');
    $('edit-flag').textContent = `Editing the week of ${prettyDate(date)}`;
    $('edit-flag').hidden = false;
    $('btn-save').textContent = 'Save changes';
    $('btn-cancel-edit').hidden = false;
    $('in-date').value = o.date;
    $('in-count').value = String(o.customers);
    $('in-label').value = o.label;
    $('in-note').value = o.note;
    $('form-status').textContent = '';
    $('save-result').hidden = true;
    $('in-count').focus({ preventScroll: true });
  }

  async function deleteRow(date) {
    const ok = await confirmBox(`Delete the week of ${prettyDate(date)}? Later weeks will be renumbered and everything recalculated.`, 'Delete');
    if (!ok) return;
    if (editingDate === date) resetForm();
    commit((s) => { s.observations = s.observations.filter((o) => o.date !== date); });
  }

  // ---------- Methods page (FR-4, §4) ----------
  function renderMethodCards() {
    document.querySelectorAll('.method-card').forEach((card) => {
      const m = card.dataset.method;
      const selected = m === state.method;
      card.classList.toggle('selected', selected);
      card.querySelector('input[type=radio]').checked = selected;
      card.querySelector('.mc-params').innerHTML = '';
    });
    renderParamControls();
  }

  function renderParamControls() {
    const m = state.method;
    const p = state.params[m];
    const box = document.querySelector(`.mc-params[data-params="${m}"]`);
    setErr('err-params', '');
    if (m === 'naive') { box.innerHTML = ''; return; }
    if (m === 'ma' || m === 'wma') {
      let html = `<div class="param">
        <span class="param-label">How many weeks to average (n)</span>
        <span class="param-help">Fewer weeks reacts faster to change; more weeks gives a smoother forecast.</span>
        <div class="slider-row">
          <input type="range" id="p-n" min="${FC.LIMITS.n.min}" max="${FC.LIMITS.n.max}" step="1" value="${p.n}" aria-label="Number of weeks">
          <input type="number" id="p-n-num" min="${FC.LIMITS.n.min}" max="${FC.LIMITS.n.max}" step="1" value="${p.n}" aria-label="Number of weeks value">
        </div></div>`;
      if (m === 'wma') {
        html += `<div class="param">
          <span class="param-label">Weights, newest week first</span>
          <span class="param-help">How much each week counts. They must add up to 1.</span>
          <div class="weights" id="weights-box"></div></div>`;
      }
      box.innerHTML = html;
      const renderWeights = () => {
        const wb = $('weights-box');
        if (!wb) return;
        wb.innerHTML = state.params.wma.weights.map((w, i) =>
          `<label>${i === 0 ? 'Last week' : i + 1 + ' weeks ago'}<input type="number" class="p-w" data-i="${i}" step="0.01" min="0" max="1" value="${+w.toFixed(4)}" aria-label="Weight ${i + 1}"></label>`).join('');
        wb.querySelectorAll('.p-w').forEach((inp) => inp.addEventListener('input', () => {
          const weights = [...wb.querySelectorAll('.p-w')].map((x) => (x.value.trim() === '' ? NaN : Number(x.value)));
          const cand = { n: state.params.wma.n, weights };
          const err = FC.validateParams('wma', cand);
          wb.querySelectorAll('.p-w').forEach((x) => x.classList.toggle('invalid', !!err));
          if (err) { setErr('err-params', err + ' Until then, results use the last valid weights.'); return; }
          setErr('err-params', '');
          commit((s) => { s.params.wma = cand; });
        }));
      };
      const applyN = (v, source) => {
        const n = Number(v);
        if (n === state.params[m].n) return;
        // When n changes, the WMA weights reset to equal weights (1/n each) so the set stays valid.
        const cand = m === 'ma' ? { n } : { n, weights: equalWeights(n) };
        const err = FC.validateParams(m, cand);
        if (err) { setErr('err-params', err); return; }
        setErr('err-params', '');
        if (source === 'slider') $('p-n-num').value = n; else $('p-n').value = n;
        commit((s) => { s.params[m] = cand; });
        renderWeights();
      };
      $('p-n').addEventListener('input', (e) => applyN(e.target.value, 'slider'));
      $('p-n-num').addEventListener('input', (e) => applyN(e.target.value, 'num'));
      renderWeights();
      return;
    }
    if (m === 'es') {
      box.innerHTML = `<div class="param">
        <span class="param-label">Smoothing constant (α)</span>
        <span class="param-help">Higher α reacts faster to the latest week; lower α gives a steadier forecast.</span>
        <div class="slider-row">
          <input type="range" id="p-alpha" min="${FC.LIMITS.alpha.min}" max="${FC.LIMITS.alpha.max}" step="0.01" value="${p.alpha}" aria-label="Alpha">
          <input type="number" id="p-alpha-num" min="${FC.LIMITS.alpha.min}" max="${FC.LIMITS.alpha.max}" step="0.01" value="${p.alpha}" aria-label="Alpha value">
        </div></div>`;
      const applyA = (v, fromSlider) => {
        const cand = { alpha: Number(v) };
        const err = v === '' ? 'Enter a value for α.' : FC.validateParams('es', cand);
        if (err) { setErr('err-params', err + ' Until then, results use the last valid α.'); return; }
        setErr('err-params', '');
        if (fromSlider) $('p-alpha-num').value = v; else $('p-alpha').value = v;
        commit((s) => { s.params.es = cand; });
      };
      $('p-alpha').addEventListener('input', (e) => applyA(e.target.value, true));
      $('p-alpha-num').addEventListener('input', (e) => applyA(e.target.value, false));
    }
  }
  function equalWeights(n) {
    const w = Array.from({ length: n }, () => +(1 / n).toFixed(4));
    w[0] = +(1 - w.slice(1).reduce((a, b) => a + b, 0)).toFixed(4); // make them sum to exactly 1
    return w;
  }
  function selectMethod(m) {
    if (m === state.method) return;
    commit((s) => { s.method = m; });
    renderMethodCards();
  }

  // ---------- Settings page (FR-7, FR-10, §5) ----------
  function syncSettingInputs() {
    for (const [k, r] of Object.entries(SETTING_RULES)) {
      $(r.input).value = state.settings[k];
      setErr(r.err, '', r.input);
    }
  }
  function bindSettings() {
    for (const [k, r] of Object.entries(SETTING_RULES)) {
      $(r.input).addEventListener('input', (e) => {
        const raw = e.target.value;
        const v = Number(raw);
        if (raw === '' || !isFinite(v) || v < r.min || v > r.max) {
          setErr(r.err, `${r.label} must be between ${r.min} and ${r.max}. Schedulr keeps using the last valid value.`, r.input);
          return;
        }
        setErr(r.err, '', r.input);
        commit((s) => { s.settings[k] = v; });
      });
    }
  }

  // ---------- Dialog ----------
  function confirmBox(text, okLabel) {
    const dlg = $('confirm-dialog');
    if (typeof dlg.showModal !== 'function') return Promise.resolve(window.confirm(text));
    $('confirm-text').textContent = text;
    $('confirm-ok').textContent = okLabel || 'Confirm';
    dlg.returnValue = 'cancel';
    dlg.showModal();
    return new Promise((resolve) => {
      dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
    });
  }

  // ---------- Charts (§7) ----------
  let trafficChart = null, tsChart = null;
  const COLORS = { actual: '#1f4e8c', forecast: '#e07b00', pos: 'rgba(192,57,43,.55)', neg: 'rgba(31,78,140,.45)', ts: '#2c3e50', bad: '#c0392b', limit: '#c0392b' };

  function periodTitle(i) {
    const o = state.observations[i];
    if (!o) return `Period ${i + 1} · next week (forecast)`;
    return `Period ${i + 1} · week of ${prettyDate(o.date)}${o.label ? ' · ' + o.label : ''}`;
  }

  function makeCharts() {
    if (typeof Chart === 'undefined') return;
    Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
    Chart.defaults.color = '#5d6b7d';
    trafficChart = new Chart($('chart-traffic'), {
      type: 'line',
      data: { labels: [], datasets: [
        { label: 'Actual customers', data: [], borderColor: COLORS.actual, backgroundColor: COLORS.actual, borderWidth: 2.5, pointRadius: 3, tension: 0 },
        { label: 'Forecast', data: [], borderColor: COLORS.forecast, backgroundColor: COLORS.forecast, borderDash: [6, 4], borderWidth: 2, pointRadius: 2.5, tension: 0 },
        { label: 'Next-week forecast', data: [], borderColor: COLORS.forecast, backgroundColor: '#fff', pointStyle: 'rectRot', pointRadius: 8, pointHoverRadius: 9, pointBorderWidth: 2.5, showLine: false },
      ] },
      options: {
        animation: false, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        scales: { x: { title: { display: true, text: 'Period (week number)' }, grid: { display: false } }, y: { title: { display: true, text: 'Customers' }, ticks: { callback: (v) => nf0.format(v) } } },
        plugins: {
          legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } },
          tooltip: { callbacks: { title: (items) => periodTitle(items[0].dataIndex), label: (c) => (c.raw === null ? null : `${c.dataset.label}: ${fmt1(c.raw)}`) } },
        },
      },
    });
    tsChart = new Chart($('chart-ts'), {
      data: { labels: [], datasets: [
        { type: 'bar', label: 'Forecast error', data: [], backgroundColor: [], yAxisID: 'y', order: 3 },
        { type: 'line', label: 'Tracking Signal', data: [], borderColor: COLORS.ts, pointBackgroundColor: [], pointBorderColor: [], pointRadius: [], borderWidth: 2, yAxisID: 'y1', order: 1 },
        { type: 'line', label: 'Warning limit (±)', data: [], borderColor: COLORS.limit, borderDash: [5, 5], borderWidth: 1.5, pointRadius: 0, yAxisID: 'y1', order: 2 },
        { type: 'line', label: 'Lower limit', data: [], borderColor: COLORS.limit, borderDash: [5, 5], borderWidth: 1.5, pointRadius: 0, yAxisID: 'y1', order: 2 },
      ] },
      options: {
        animation: false, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        scales: {
          x: { title: { display: true, text: 'Period (week number)' }, grid: { display: false } },
          y: { position: 'left', title: { display: true, text: 'Error (customers)' }, ticks: { callback: (v) => nf0.format(v) } },
          y1: { position: 'right', title: { display: true, text: 'Tracking Signal' }, grid: { drawOnChartArea: false } },
        },
        plugins: {
          legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8, filter: (l) => l.text !== 'Lower limit' } },
          tooltip: { callbacks: {
            title: (items) => periodTitle(items[0].dataIndex),
            label: (c) => {
              if (c.raw === null) return null;
              if (c.datasetIndex === 0) return `Error: ${signed1(c.raw)}`;
              if (c.datasetIndex === 1) return `Tracking Signal: ${fmt2(c.raw)}`;
              return c.datasetIndex === 2 ? `Warning limit: ±${trimNum(c.raw)}` : null;
            },
          } },
        },
      },
    });
  }

  function showPlaceholder(canvasId, phId, msg) {
    $(phId).hidden = !msg;
    $(phId).textContent = msg || '';
    $(canvasId).style.visibility = msg ? 'hidden' : 'visible';
  }

  function renderCharts(a) {
    if (!trafficChart) return;
    const n = state.observations.length;
    const A = state.observations.map((o) => o.customers);
    const need = a.method === 'ma' || a.method === 'wma' ? a.params.n : 1;

    if (a.next === null) {
      showPlaceholder('chart-traffic', 'ph-traffic', `${FC.METHODS[a.method].name} needs at least ${need} week${need > 1 ? 's' : ''} of data. You have ${n}.`);
    } else {
      showPlaceholder('chart-traffic', 'ph-traffic', '');
      trafficChart.data.labels = Array.from({ length: n + 1 }, (_, i) => String(i + 1));
      trafficChart.data.datasets[0].data = [...A, null];
      trafficChart.data.datasets[1].data = a.forecasts.slice(0, n).concat([null]);
      trafficChart.data.datasets[2].data = Array.from({ length: n + 1 }, (_, i) => (i === n ? a.next : null));
      trafficChart.update('none');
    }

    if (a.count === 0) {
      showPlaceholder('chart-ts', 'ph-ts', `Errors appear once a forecast can be compared with an actual week (${need + 1} weeks for ${FC.METHODS[a.method].name}). You have ${n}.`);
    } else {
      showPlaceholder('chart-ts', 'ph-ts', '');
      const lim = state.settings.tsLimit;
      const ds = tsChart.data.datasets;
      tsChart.data.labels = Array.from({ length: n }, (_, i) => String(i + 1));
      ds[0].data = a.rows.map((r) => (r.forecast === null ? null : r.error));
      ds[0].backgroundColor = a.rows.map((r) => (r.error > 0 ? COLORS.pos : COLORS.neg));
      ds[1].data = a.rows.map((r) => (r.forecast === null ? null : r.ts));
      ds[1].pointBackgroundColor = a.rows.map((r) => (r.outOfControl ? COLORS.bad : COLORS.ts));
      ds[1].pointBorderColor = ds[1].pointBackgroundColor;
      ds[1].pointRadius = a.rows.map((r) => (r.outOfControl ? 6 : 3));
      ds[2].data = Array(n).fill(lim);
      ds[3].data = Array(n).fill(-lim);
      // Both axes symmetric about zero so the error bars and the TS line share one zero line.
      const maxTs = Math.max(lim, ...a.rows.map((r) => (r.ts === null || r.ts === undefined ? 0 : Math.abs(r.ts))));
      const tsTop = Math.ceil(maxTs + 1);
      tsChart.options.scales.y1.min = -tsTop;
      tsChart.options.scales.y1.max = tsTop;
      const maxErr = Math.max(1, ...a.rows.map((r) => (r.forecast === null ? 0 : Math.abs(r.error))));
      const step = Math.pow(10, Math.floor(Math.log10(maxErr)));
      const errTop = Math.ceil((maxErr * 1.1) / step) * step;
      tsChart.options.scales.y.min = -errTop;
      tsChart.options.scales.y.max = errTop;
      tsChart.update('none');
    }
  }

  // ---------- Render everything (FR-9: no reload) ----------
  function render() {
    const A = state.observations.map((o) => o.customers);
    const all = {};
    for (const m of METHOD_KEYS) all[m] = FC.analyse(A, m, state.params[m], state.settings);
    const a = all[state.method];
    renderHome(a);
    renderRecordSide(a);
    renderAccuracy(a);
    renderCharts(a);
    renderComparison(all);
    renderHistory(a);
  }

  function gapHtml(a, i) {
    const r = a.rows[i];
    const g = r.gap;
    const head = g === 0
      ? `${esc(weekName(i))}: staffed exactly right`
      : `${esc(weekName(i))}: ${g > 0 ? 'understaffed' : 'overstaffed'} by ${fmt0(Math.abs(g))} hours (${money(Math.abs(r.gapCost))})`;
    const detail = `${fmt0(r.actual)} customers came in, which needed ${fmt0(r.hoursNeeded)} staff hours. The forecast scheduled ${fmt0(r.hoursScheduled)}.`;
    const advice = g > 0 ? ' Customers may have waited longer than usual.' : g < 0 ? ' Some paid hours were probably idle.' : '';
    return { cls: g > 0 ? 'under' : g < 0 ? 'over' : 'exact', html: `<span class="gm-head">${head}</span><p>${detail}${advice}</p>` };
  }

  function renderHome(a) {
    const n = state.observations.length;
    const S = state.settings;
    $('home-empty').hidden = n > 0;
    $('home-main').hidden = n === 0;
    if (!n) return;

    const nextMonday = isoDate(addDays(parseIso(state.observations[n - 1].date), 7));
    $('home-next-week').textContent = `For the week of ${prettyDate(nextMonday)}`;
    $('plan-shifts-label').textContent = `${trimNum(S.shiftLength)}-hour shifts`;
    if (a.plan) {
      $('plan-hours').textContent = fmt0(a.plan.hours);
      $('plan-shifts').textContent = fmt0(a.plan.shifts);
      $('plan-cost').textContent = money(a.plan.cost);
      $('home-forecast-line').innerHTML =
        `Based on a forecast of <strong>${fmt1(a.next)} customers</strong> using ${esc(methodLabel(a.method, a.params))}, ` +
        `${trimNum(S.customersPerHour)} customers per staff-hour and ${money(S.wage)}/hour. <a href="#/methods">Change method</a> · <a href="#/settings">Change assumptions</a>`;
    } else {
      $('plan-hours').textContent = $('plan-shifts').textContent = $('plan-cost').textContent = '—';
      const need = a.params.n || 1;
      $('home-forecast-line').innerHTML = `${esc(FC.METHODS[a.method].name)} needs at least ${need} weeks of data to forecast. You have ${n}. <a href="#/record">Record a week</a>`;
    }

    // Last week's result (FR-8)
    const last = a.rows[n - 1];
    const gm = $('gap-message');
    if (last && last.forecast !== null) {
      const g = gapHtml(a, n - 1);
      gm.className = 'gap-message ' + g.cls;
      gm.innerHTML = g.html;
      gm.hidden = false;
      $('gap-empty').hidden = true;
    } else {
      gm.hidden = true;
      $('gap-empty').hidden = false;
    }

    // Forecast health (FR-10) in plain words
    const h = $('health');
    if (a.ts === null) {
      h.className = 'health none';
      h.innerHTML = `<span class="health-icon">?</span><div><strong>Not enough data yet</strong><p>Schedulr needs a few forecasts to compare with actual weeks before it can check for drift.</p></div>`;
    } else if (!a.tsOut) {
      h.className = 'health ok';
      h.innerHTML = `<span class="health-icon">✓</span><div><strong>On track</strong><p>Forecasts are not consistently too high or too low. Tracking Signal ${fmt2(a.ts)} is inside the ±${trimNum(S.tsLimit)} limit.</p></div>`;
    } else {
      const low = a.ts > 0;
      h.className = 'health bad';
      h.innerHTML = `<span class="health-icon">!</span><div><strong>Forecasts are running too ${low ? 'low' : 'high'}</strong><p>Tracking Signal ${fmt2(a.ts)} is outside the ±${trimNum(S.tsLimit)} limit, so recent weeks have been ${low ? 'busier' : 'quieter'} than forecast. ${low ? 'You risk understaffing.' : 'You risk paying for idle hours.'} Try another method on the <a href="#/methods">Methods</a> page.</p></div>`;
    }
  }

  function renderRecordSide(a) {
    const obs = state.observations;
    const list = $('recent-list');
    const recent = obs.slice(-5).reverse();
    list.innerHTML = recent.map((o) => `<li><span class="r-date">${esc(o.label || 'Week of ' + shortDate(o.date))} · ${esc(shortDate(o.date))}</span><span class="r-count">${fmt0(o.customers)}</span></li>`).join('');
    $('recent-empty').hidden = obs.length > 0;

    const panel = $('save-result');
    if (!lastSaved) return;
    const i = obs.findIndex((o) => o.date === lastSaved.date);
    if (i < 0) { panel.hidden = true; return; }
    let html = `<h2>${lastSaved.wasEditing ? 'Changes saved' : 'Week saved'}</h2><p><strong>${esc(prettyDate(lastSaved.date))}:</strong> ${fmt0(obs[i].customers)} customers.</p>`;
    if (a.rows[i] && a.rows[i].forecast !== null) {
      const g = gapHtml(a, i);
      html += `<div class="gap-message ${g.cls}">${g.html}</div>`;
    }
    if (a.plan) html += `<p>Next week's plan is now <strong>${fmt0(a.plan.hours)} hours · ${fmt0(a.plan.shifts)} shifts · ${money(a.plan.cost)}</strong>.</p>`;
    html += `<div class="btn-row"><a class="btn btn-primary" href="#/home">See next week's plan</a><button type="button" class="btn" id="btn-another">Record another week</button></div>`;
    panel.innerHTML = html;
    panel.hidden = false;
    $('btn-another').addEventListener('click', () => { panel.hidden = true; lastSaved = null; $('in-count').focus(); });
  }

  function renderAccuracy(a) {
    const S = state.settings;
    $('acc-method').textContent = methodLabel(a.method, a.params);
    $('card-mad').textContent = a.mad === null ? '—' : fmt1(a.mad);
    $('card-mape').textContent = a.mape === null ? '—' : fmt2(a.mape) + '%';
    $('card-ts').textContent = fmt2(a.ts);
    const tsWrap = $('card-ts-wrap');
    tsWrap.classList.toggle('ts-good', a.ts !== null && !a.tsOut);
    tsWrap.classList.toggle('ts-bad', a.tsOut);
    $('card-ts-sub').textContent = a.ts === null
      ? 'Checks whether forecasts keep missing in the same direction.'
      : a.tsOut
        ? `Outside the ±${trimNum(S.tsLimit)} limit: forecasts keep coming in too ${a.ts > 0 ? 'low' : 'high'}.`
        : `Inside the ±${trimNum(S.tsLimit)} limit: no sign of forecasts drifting.`;

    // Out-of-control banner: most recent breach (FR-10)
    const breaches = a.rows.filter((r) => r.outOfControl);
    const banner = $('banner');
    if (breaches.length) {
      const b = breaches[breaches.length - 1];
      banner.textContent = `Warning: the Tracking Signal went outside ±${trimNum(S.tsLimit)} at period ${b.period} (TS = ${fmt2(b.ts)}). The forecast may be biased.`;
      banner.hidden = false;
    } else banner.hidden = true;
  }

  function renderComparison(all) {
    const rows = METHOD_KEYS.map((m) => all[m]);
    const best = (key, fn = (x) => x) => {
      const vals = rows.map((r) => r[key]).filter((v) => v !== null).map(fn);
      return vals.length ? Math.min(...vals) : null;
    };
    const bMad = best('mad'), bMse = best('mse'), bMape = best('mape'), bTs = best('ts', Math.abs);
    const cls = (v, b, fn = (x) => x) => (v !== null && b !== null && Math.abs(fn(v) - b) < 1e-9 ? ' best' : '');
    $('compare-table').querySelector('tbody').innerHTML = rows.map((r) => `
      <tr class="${r.method === state.method ? 'current-method' : ''}">
        <td>${FC.METHODS[r.method].name}</td>
        <td>${esc(paramText(r.method, r.params))}</td>
        <td class="num${cls(r.mad, bMad)}">${fmt1(r.mad)}</td>
        <td class="num${cls(r.mse, bMse)}">${fmt1(r.mse)}</td>
        <td class="num${cls(r.mape, bMape)}">${r.mape === null ? '—' : fmt2(r.mape) + '%'}</td>
        <td class="num${r.tsOut ? ' red' : cls(r.ts, bTs, Math.abs)}">${fmt2(r.ts)}</td>
        <td class="num">${fmt1(r.next)}</td>
        <td class="num">${r.plan ? fmt0(r.plan.hours) : '—'}</td>
      </tr>`).join('');

    // Plain-language recommendation based on lowest MAD.
    const rec = $('recommend');
    const winner = rows.filter((r) => r.mad !== null).sort((x, y) => x.mad - y.mad)[0];
    if (!winner) {
      rec.textContent = 'Record a few more weeks so the methods can be compared.';
    } else if (winner.method === state.method) {
      rec.innerHTML = `<strong>${FC.METHODS[winner.method].name}</strong> has the smallest average miss (MAD ${fmt1(winner.mad)}), and it's the method you're using.`;
    } else {
      rec.innerHTML = `<strong>${FC.METHODS[winner.method].name}</strong> has the smallest average miss for your data (MAD ${fmt1(winner.mad)}, compared with ${fmt1(all[state.method].mad)} for the method you're using). <button type="button" class="btn" id="btn-use-best">Use ${FC.METHODS[winner.method].name}</button>`;
      $('btn-use-best').addEventListener('click', () => selectMethod(winner.method));
    }
  }

  function renderHistory(a) {
    const tbody = $('history-table').querySelector('tbody');
    $('history-empty').hidden = state.observations.length > 0;
    tbody.innerHTML = a.rows.map((r, i) => {
      const o = state.observations[i];
      const has = r.forecast !== null;
      const blank = (c = '') => `<td class="num blank${c}">—</td>`;
      const gapCell = has
        ? `<td class="num ${r.gap > 0 ? 'under' : r.gap < 0 ? 'over' : ''}">${r.gap > 0 ? 'Under ' : r.gap < 0 ? 'Over ' : ''}${fmt0(Math.abs(r.gap))} h (${money(Math.abs(r.gapCost))})</td>`
        : blank();
      return `<tr class="${r.outOfControl ? 'out-row' : ''}" data-period="${r.period}">
        <td class="num">${r.period}</td>
        <td>${esc(prettyDate(o.date))}</td>
        <td>${esc(o.label)}${o.note ? `<span class="note-chip" title="${esc(o.note)}">· note</span>` : ''}</td>
        <td class="num">${fmt0(r.actual)}</td>
        ${has ? `<td class="num">${fmt1(r.forecast)}</td>` : blank()}
        ${has ? `<td class="num">${signed1(r.error)}</td>` : blank()}
        ${has ? `<td class="num calc">${fmt1(r.absError)}</td>` : blank(' calc')}
        ${has ? `<td class="num calc">${signed1(r.rsfe)}</td>` : blank(' calc')}
        ${has ? `<td class="num calc">${fmt1(r.mad)}</td>` : blank(' calc')}
        ${has ? `<td class="num calc ts-cell">${fmt2(r.ts)}</td>` : blank(' calc')}
        ${has ? `<td class="num calc">${fmt0(r.hoursScheduled)}</td>` : blank(' calc')}
        ${has ? `<td class="num calc">${fmt0(r.hoursNeeded)}</td>` : blank(' calc')}
        ${gapCell}
        <td><button type="button" class="btn-link" data-edit="${o.date}">Edit</button><button type="button" class="btn-link danger" data-del="${o.date}">Delete</button></td>
      </tr>`;
    }).join('');
  }

  // ---------- CSV export, example data, reset (FR-12, FR-13) ----------
  function csvCell(v) {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function exportCsv() {
    if (!state.observations.length) { confirmBox('There is nothing to export yet. Record a week first.', 'OK'); return; }
    const a = FC.analyse(state.observations.map((o) => o.customers), state.method, state.params[state.method], state.settings);
    const head = ['period', 'date', 'label', 'customers', 'note', 'forecast', 'error', 'abs_error', 'rsfe', 'mad', 'tracking_signal', 'hours_scheduled', 'hours_needed', 'staffing_gap_hours', 'staffing_gap_dollars'];
    const r4 = (x) => (x === null || x === undefined ? '' : Math.round(x * 10000) / 10000);
    const lines = [head.join(',')].concat(a.rows.map((r, i) => {
      const o = state.observations[i];
      return [r.period, o.date, o.label, o.customers, o.note, r4(r.forecast), r4(r.error), r4(r.absError), r4(r.rsfe), r4(r.mad), r4(r.ts), r.hoursScheduled ?? '', r.hoursNeeded ?? '', r.gap ?? '', r4(r.gapCost)].map(csvCell).join(',');
    }));
    const blob = new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `schedulr-history-${isoDate(new Date())}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function loadExample() {
    if (state.observations.length) {
      const ok = await confirmBox('Replace your current history with the 8-week example data? This also restores the default method and settings.', 'Load example');
      if (!ok) return;
    }
    lastSaved = null;
    commit((s) => {
      s.observations = clone(EXAMPLE);
      s.method = 'ma';
      s.params = clone(FC.DEFAULT_PARAMS);
      s.settings = { ...DEFAULT_SETTINGS };
    });
    resetForm();
    renderMethodCards();
    syncSettingInputs();
    go('home');
  }

  async function resetHistory() {
    if (!state.observations.length) return;
    const ok = await confirmBox(`Delete all ${state.observations.length} recorded weeks? This can't be undone. Export a CSV first if you want a backup.`, 'Delete everything');
    if (!ok) return;
    lastSaved = null;
    commit((s) => { s.observations = []; });
    resetForm();
  }

  // ---------- Wire up ----------
  function init() {
    makeCharts();
    resetForm();
    syncSettingInputs();
    bindSettings();
    renderMethodCards();
    $('entry-form').addEventListener('submit', onSubmit);
    $('btn-cancel-edit').addEventListener('click', () => { resetForm(); $('form-status').textContent = ''; go('history'); });
    document.querySelectorAll('input[name=method]').forEach((r) => r.addEventListener('change', (e) => selectMethod(e.target.value)));
    $('history-table').addEventListener('click', (e) => {
      const ed = e.target.closest('[data-edit]');
      const de = e.target.closest('[data-del]');
      if (ed) startEdit(ed.dataset.edit);
      if (de) deleteRow(de.dataset.del);
    });
    $('toggle-detail').addEventListener('change', (e) => $('history-table').classList.toggle('simple', !e.target.checked));
    $('btn-example').addEventListener('click', loadExample);
    $('btn-example-home').addEventListener('click', loadExample);
    $('btn-export').addEventListener('click', exportCsv);
    $('btn-export-2').addEventListener('click', exportCsv);
    $('btn-reset').addEventListener('click', resetHistory);
    window.addEventListener('hashchange', showRoute);
    if (!storageOK) showStorageWarning();
    render();
    showRoute();
  }
  init();
})();
