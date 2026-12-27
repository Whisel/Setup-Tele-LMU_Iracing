(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});
  const U = STA.util, A = () => STA.app, S = () => STA.session;
  let live = [];

  const h = (...a) => STA.app.h(...a);
  const view = () => document.getElementById('view');
  const ui = () => STA.app.state.ui;

  function clear() { for (const c of live) c.destroy(); live = []; view().innerHTML = ''; }
  function empty(title, text) { return h('div', { class: 'blank' }, [h('h2', { text: title }), h('p', { text })]); }
  function download(name, text, type) {
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: type || 'text/csv' })), download: name });
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function table(cols, rows, opts) {
    opts = opts || {};
    return h('div', { class: 'tablewrap' + (opts.tall ? ' tall' : '') }, h('table', { class: 'data ' + (opts.cls || '') }, [
      h('thead', {}, h('tr', {}, cols.map((c) => h('th', { class: c.num ? 'num' : '', text: c.label, title: c.title || null })))),
      h('tbody', {}, rows.map((r) => h('tr', { class: r._cls || '', onclick: r._click || null, tabindex: r._click ? '0' : null },
        cols.map((c) => { const v = r[c.key]; return h('td', { class: (c.num ? 'num ' : '') + (c.cls || '') + (r._cell && r._cell[c.key] ? ' ' + r._cell[c.key] : '') }, v instanceof Node ? v : [v == null ? '' : String(v)]); })))),
    ]));
  }
  function gearingBlock(g) {
    if (!g || !g.fastest) return null;
    const f = g.fastest, pct = Math.round(f.reach * 100), sp = (v) => A().speed(v).toFixed(0) + ' ' + A().speedUnit();
    const verdict = { short: 'Too short for this track: out of revs in top gear.', unused: 'Too long for this track: gear ' + g.gears + ' is never used.',
      long: 'Too long for this track: shorter gearing would keep the engine nearer peak power.', missed: 'Out of revs in gear ' + g.topGear + ' with gear ' + g.gears + ' never taken.',
      ok: 'About right for this track: top gear is in the power band at the fastest point.' }[g.verdict] || '';
    return h('div', { class: 'skipped' }, [h('h3', { text: 'Gearing' }),
      h('p', {}, ['Fastest point ' + sp(f.speed) + ' in gear ' + f.gear + ' of ' + g.gears + ' at ' + Math.round(f.rpm) + ' rpm, ' + pct + '% of where you change up (' + Math.round(g.shiftRpm) + ' rpm). ' + verdict
        + (g.fixed ? ' This setup has no gearing to change.' : '')]),
      h('h3', { class: 'sub', text: 'Each gear' }), h('div', {}, [table([{ key: 'gear', label: 'Gear', num: true }, { key: 'share', label: 'Share of lap', num: true }, { key: 'revs', label: 'Revs at full throttle', num: true }, { key: 'top', label: 'Fastest in gear', num: true }],
        g.table.map((t) => ({ gear: t.gear, share: Math.round(t.share * 100) + '%', revs: t.rpmLo != null ? Math.round(t.rpmLo) + '–' + Math.round(t.rpmHi) : '', top: t.vmax ? sp(t.vmax) : '' })))])]);
  }
  const confTag = (c) => h('span', { class: 'conf ' + c, title: 'Confidence: ' + c, 'aria-label': c + ' confidence' }, [h('i', {}), c]);

  function pair() {
    const laps = A().overlayLaps();
    if (!laps.length) return null;
    const a = laps[0];
    for (const l of laps) {
      const cache = new Map();
      l.on = (name) => {
        if (l === a) return a.grid[name] || null;
        if (!cache.has(name)) cache.set(name, l.grid[name] && !Array.isArray(l.grid[name]) ? S().onGrid(a.grid, l.grid, l.grid[name]) : null);
        return cache.get(name);
      };
      l.delta = l === a ? null : S().deltaTime(a.grid, l.grid);
    }
    const b = laps[1] || null;
    const corners = a.session.corners && a.session.refLap ? a.session.corners : [];
    return { a, b, laps, others: laps.slice(1), onA: (name) => (b ? b.on(name) : null), corners, delta: b ? b.delta : null };
  }

  function statsFor(p, lap, c, prev) {
    const k = (lap.grid.n - 1) / (p.a.grid.n - 1);
    if (k === 1) return S().cornerStats(lap.grid, c, prev);
    return S().cornerStats(lap.grid, Object.assign({}, c, { a: Math.round(c.a * k), b: Math.round(c.b * k) }), prev == null ? null : Math.round(prev * k));
  }

  function cornerRows(p) {
    return p.corners.map((c, i) => {
      const prev = i > 0 ? p.corners[i - 1].b : null;
      const stats = p.laps.map((l) => statsFor(p, l, c, prev));
      return { c, stats, sa: stats[0], sb: stats[1] || null };
    });
  }

  const CHANNELS = [
    ['speed', 'Speed'], ['throttle', 'Throttle'], ['brake', 'Brake'], ['steer', 'Steering'], ['gear', 'Gear'], ['rpm', 'Engine speed'],
    ['latG', 'Lateral G'], ['longG', 'Longitudinal G'], ['delta', 'Time difference'],
  ];

  function tracePanels(p) {
    const on = ui().channels;
    const g = p.a.grid, scale = (arr, k) => { if (!arr) return null; const o = new Float32Array(arr.length); for (let i = 0; i < arr.length; i++) o[i] = arr[i] * k; return o; };
    const kS = A().state.speedUnit === 'mph' ? 2.236936 : 3.6;
    const all = (name, k) => p.laps.map((l) => ({ name: l.letter, colorVar: l.colorVar, muted: l.muted, data: k ? scale(l.on(name), k) : l.on(name) }));
    const R = p.a.letter, panels = [];
    if (on.speed) panels.push({ key: 'speed', label: 'Speed', unit: A().speedUnit(), dec: 1, height: 150, series: all('speed', kS) });
    if (on.delta && p.others.length) panels.push({ key: 'delta', label: 'Time difference to lap ' + R, unit: 's (above zero: behind lap ' + R + ')', dec: 3, height: 84, zero: true, noDiff: true,
      series: p.others.map((l) => ({ name: l.letter, colorVar: l.colorVar, muted: l.muted, data: l.delta })) });
    if (on.throttle) panels.push({ key: 'throttle', label: 'Throttle', unit: '%', dec: 0, height: 70, min: 0, max: 100, series: all('throttle', 100) });
    if (on.brake) panels.push({ key: 'brake', label: 'Brake', unit: '%', dec: 0, height: 70, min: 0, max: 100, series: all('brake', 100) });
    if (on.steer && g.steer) panels.push({ key: 'steer', label: 'Steering', unit: p.a.session.meta.steerUnit + ', left is positive', dec: 1, height: 84, zero: true, series: all('steer') });
    if (on.gear && g.gear) panels.push({ key: 'gear', label: 'Gear', unit: '', dec: 0, height: 60, step: true, series: all('gear') });
    if (on.rpm && g.rpm) panels.push({ key: 'rpm', label: 'Engine speed', unit: 'rpm', dec: 0, height: 80, series: all('rpm') });
    if (on.latG && g.latG) panels.push({ key: 'latG', label: 'Lateral G', unit: 'g, left is positive', dec: 2, height: 80, zero: true, series: all('latG') });
    if (on.longG && g.longG) panels.push({ key: 'longG', label: 'Longitudinal G', unit: 'g, braking is negative', dec: 2, height: 80, zero: true, series: all('longG') });
    return panels;
  }

  function mapData(p, mode) {
    const g = p.a.grid, R = p.a.letter;
    const css = STA.charts.css, legend = [];
    const line = (l) => ({ name: l.letter, colorVar: l.colorVar, muted: l.muted, x: l.grid.x, y: l.grid.y, width: 2 });
    let lines = [line(p.a)], points = null;
    if (mode === 'speed') {
      const dark = document.documentElement.dataset.theme === 'dark';
      const ramp = dark ? ['#104281', '#184f95', '#256abf', '#3987e5', '#6da7ec', '#9ec5f4', '#cde2fb'] : ['#b7d3f6', '#86b6ef', '#5598e7', '#2a78d6', '#1c5cab', '#104281', '#0d366b'];
      const [lo, hi] = U.minMax(g.speed);
      lines[0].colors = Array.from(g.speed, (v) => (v === v ? ramp[Math.min(ramp.length - 1, Math.floor(((v - lo) / Math.max(1e-6, hi - lo)) * ramp.length))] : 'transparent'));
      legend.push({ ramp, lo: A().speed(lo).toFixed(0), hi: A().speed(hi).toFixed(0) + ' ' + A().speedUnit(), label: 'Lap ' + R + ' speed' });
    } else if (mode === 'pedals') {
      const thr = css('--thr'), brk = css('--brk'), coast = css('--muted');
      lines[0].colors = Array.from(g.throttle, (v, i) => (v !== v ? 'transparent' : g.brake[i] > 0.05 ? brk : v > 0.2 ? thr : coast));
      legend.push({ swatches: [[thr, 'On throttle'], [brk, 'Braking'], [coast, 'Coasting']], label: 'Lap ' + R + ' pedals' });
    } else if (mode === 'tyres') {
      const s = p.a.session, tm = STA.tyres.modeOf(s), win = STA.tyres.windowFor(s.meta.sim, s.meta.car, s.meta.carClass);
      const which = ui().tyreWheel == null ? 'hot' : ui().tyreWheel;
      const lm = STA.tyres.lapMap(g, which, tm, win), cols = tyreColours();
      lines[0].colors = Array.from(lm.cls, (k, i) => (g.speed[i] !== g.speed[i] ? 'transparent' : cols[k + 2]));
      const who = which === 'hot' ? 'hottest tyre' : STA.tyres.WHEEL_TEXT[STA.WHEELS[which]] + ' tyre';
      const st = tm === 'window' ? STA.tyres.WIN_STEPS : STA.tyres.REL_STEPS;
      legend.push({ swatches: tm === 'window'
        ? [[cols[0], st[1] + '+ °C under'], [cols[1], 'Under'], [cols[2], 'In the window, ' + win.lo + '–' + win.hi + ' °C'], [cols[3], 'Over'], [cols[4], st[1] + '+ °C over']]
        : [[cols[0], st[1] + '+ °C cooler'], [cols[1], st[0] + '–' + st[1] + ' °C cooler'], [cols[2], 'Within ' + st[0] + ' °C of its lap average'], [cols[3], st[0] + '–' + st[1] + ' °C hotter'], [cols[4], st[1] + '+ °C hotter']],
        label: 'Lap ' + R + ', ' + who + (tm === 'window' ? ' against its window' : ' against its own lap average') });
    } else if (mode === 'ground') {
      const res = A().groundFor(p.a.session), end = groundEnd(), cols = groundColours(), lv = STA.ground.lapLevels(res, p.a.session, p.a.lap, g);
      const level = (i) => (end === 'either' ? Math.max(lv.front[i], lv.rear[i]) : lv[end][i]);
      lines[0].colors = Array.from(g.speed, (v, i) => (v === v ? cols.line[level(i)] : 'transparent'));
      points = STA.ground.shown(res).filter((x) => end === 'either' || x.axle === end).map((x) => {
        const i = U.clamp(Math.round(x.d / g.step), 0, g.n - 1);
        return { x: g.x[i], y: g.y[i], r: x.share >= 2 / 3 ? 8 : x.share >= 1 / 3 ? 6 : 4, color: cols.kind[x.kind] };
      });
      legend.push({ swatches: [[cols.line[0], 'Clear'], [cols.line[1], 'Close: within ' + STA.ground.CLOSE_MM + ' mm of the mark'], [cols.line[2], 'At the ground']].concat(res.hasKerbs ? [[cols.line[3], 'Over a kerb or paint']] : []),
        label: 'Line, lap ' + R + ': ' + { either: 'either end', front: 'front', rear: 'rear' }[end] });
      legend.push({ dots: true, swatches: [[cols.kind.low, 'Too low'], [cols.kind.soft, 'Too soft']].concat(res.hasKerbs ? [[cols.kind.kerb, 'A kerb or paint']] : []),
        label: 'Dots: places on ' + (res.laps < 3 ? 'any lap' : 'two or more laps') + ' of this run, larger when on more laps' });
    } else if (mode === 'gain' && p.b) {
      const ca = css(p.a.colorVar), cb = css(p.b.colorVar), even = css('--muted'), w = Math.round(40 / g.step), d = p.delta;
      lines[0].colors = Array.from(d, (v, i) => { const sl = d[Math.min(d.length - 1, i + w)] - d[Math.max(0, i - w)]; return sl !== sl ? 'transparent' : sl > 0.012 ? ca : sl < -0.012 ? cb : even; });
      legend.push({ swatches: [[ca, R + ' is gaining'], [cb, p.b.letter + ' is gaining'], [even, 'Even']], label: 'Time gained over each stretch, laps ' + R + ' and ' + p.b.letter });
    } else {
      lines = p.laps.filter((l) => l.grid.x).map(line);
      const named = p.laps.filter((l) => !l.muted), grey = p.laps.length - named.length;
      legend.push({ swatches: named.map((l) => [css(l.colorVar), 'Lap ' + l.letter]).concat(grey ? [[css('--lap-x'), grey + ' more in grey']] : []), label: 'Driven lines' });
    }
    return { lines, corners: p.corners.map((c) => ({ name: c.name, i: c.apex })), legend, points };
  }

  const groundEnd = () => (['front', 'rear'].indexOf(ui().groundEnd) >= 0 ? ui().groundEnd : 'either');

  function groundColours() {
    const css = STA.charts.css, dark = document.documentElement.dataset.theme === 'dark', kerb = css('--lap-0');
    return { line: dark ? ['#66655f', '#a35a5a', '#ff6b6b', kerb] : ['#c4c2ba', '#f0a3a1', '#c81e1e', kerb], kind: { low: css('--lap-4'), soft: css('--lap-3'), kerb } };
  }

  function groundPanel(s) {
    const T = STA.ground, res = A().groundFor(s), kinds = groundColours().kind, shown = T.shown(res), list = shown.slice(0, 8), single = res.places.length - shown.length;
    const where = (x) => {
      const a = Math.round(x.d0), b = Math.round(x.d1), c = (s.corners || []).find((c) => x.d >= c.dStart && x.d <= c.dEnd);
      return (a === b ? a : a + '–' + b) + '\u00a0m' + (c ? ', ' + c.name : '');
    };
    const plural = (n) => n + ' more place' + (n === 1 ? '' : 's');
    const more = [shown.length > list.length ? '+' + plural(shown.length - list.length) + ' on the map' : null, single ? '+' + plural(single) + ' on one lap only' : null].filter(Boolean);
    const hints = [T.markText(res.marks)];
    if (!res.laps) hints.push('No complete lap that counts in this run, so no place is listed.');
    else if (!T.struck(res)) hints.push('No strike on the asphalt in this run.');
    if (!res.hasKerbs) hints.push('This recording does not say where the kerbs are, so kerbs are not told apart.');
    if (res.laps && A().analysisFor(s).an.findings.some((f) => f.kind === 'bottoming' && !T.struck(res, f.axle))) hints.push('The "close to the ground" finding counts the lowest wheel. Here the middle of the axle stays clear.');
    if (shown.some((x) => x.kind !== 'kerb')) hints.push('Too low and too soft are read from how much room the car has at that speed. Your own setup changes have not confirmed the split.');
    const hasThird = !!(s.setup && STA.setup.byRole(s.setup, 'thirdSpring').length);
    return h('div', { class: 'ground' }, [
      list.length ? h('ul', { class: 'ground-cures' }, T.cures(hasThird, res.hasKerbs).filter(([k]) => shown.some((x) => x.kind === k)).map(([k, text]) => h('li', {}, [h('i', { class: 'sw dot', style: 'background:' + kinds[k] }), text]))) : null,
      list.length ? table([{ key: 'end', label: 'End' }, { key: 'where', label: 'Where' }, { key: 'speed', label: 'Speed', num: true }, { key: 'doing', label: 'Doing what' }, { key: 'laps', label: 'Laps' }, { key: 'points', label: 'Points to' }],
        list.map((x) => ({ end: x.axle === 'front' ? 'Front' : 'Rear', where: where(x), speed: A().speed(x.kmh / 3.6).toFixed(0) + ' ' + A().speedUnit(), doing: T.DOING[x.cls], laps: x.laps + ' of ' + x.of,
          points: h('span', {}, [h('i', { class: 'sw dot', style: 'background:' + kinds[x.kind] }), T.pointsTo(x)]) })), { cls: 'ground-table' }) : null,
      res.laps ? h('p', { class: 'ground-time', text: 'Under the mark: front ' + res.under.front.toFixed(2) + ' s per lap, rear ' + res.under.rear.toFixed(2) + ' s per lap.' + (more.length ? ' ' + more.join(', ') + '.' : '') }) : null,
      ...hints.map((text) => h('p', { class: 'hint', text })),
    ]);
  }

  function tyreColours() {
    return document.documentElement.dataset.theme === 'dark' ? ['#b7d3f6', '#3987e5', '#66655f', '#ec6a52', '#fbd2c8'] : ['#104281', '#5598e7', '#c4c2ba', '#e34948', '#8f1d1d'];
  }

  function legendEl(legend) {
    return h('div', { class: 'legend' }, legend.map((l) => h('div', { class: 'legend-row' }, [
      h('span', { class: 'legend-label', text: l.label }),
      l.ramp ? h('span', { class: 'legend-ramp' }, [h('span', { text: l.lo }), h('span', { class: 'ramp' }, l.ramp.map((c) => h('i', { style: 'background:' + c }))), h('span', { text: l.hi })])
        : h('span', { class: 'legend-sw' }, l.swatches.map(([c, t]) => h('span', {}, [h('i', { class: 'sw' + (l.dots ? ' dot' : ''), style: 'background:' + c }), t]))),
    ])));
  }

  function renderCompare() {
    const p = pair();
    if (!p) return view().appendChild(empty('Compare laps', 'Load a telemetry file, then use the + buttons in the lap list on the left to overlay as many laps as you like. The traces, driven lines and a corner-by-corner table appear here.'));
    const g = p.a.grid, R = p.a.letter;
    const mapBox = h('div', { class: 'mapbox' }), traces = h('div', { class: 'traces' });
    const on = ui().channels || (ui().channels = { speed: true, throttle: true, brake: true, steer: true, gear: false, rpm: false, latG: false, longG: false, delta: true });
    const chooser = h('div', { class: 'chooser' }, CHANNELS.filter(([key]) => key !== 'delta' || p.b).map(([key, label]) =>
      h('label', { class: 'check' }, [h('input', { type: 'checkbox', checked: !!on[key], onchange: (ev) => { on[key] = ev.target.checked; render(); } }), label])));
    const hint = h('p', { class: 'hint', text: 'Drag across a trace to zoom, double-click to zoom back out. Scroll on the map to zoom, drag to move.' + (p.laps.length > 2 ? ' Point at a lap in the bar above to pick it out.' : '') });
    const md = g.x ? mapData(p, 'lines') : null;
    view().appendChild(h('div', { class: 'compare' }, [
      h('section', { class: 'panel map-panel' }, [h('h2', { text: 'Driven lines' }), g.x ? mapBox : h('p', { class: 'empty', text: 'This file has no position data, so there is no map.' }), md ? legendEl(md.legend) : null]),
      h('section', { class: 'panel' }, [h('div', { class: 'panel-head' }, [h('h2', { text: p.laps.length > 1 ? p.laps.length + ' laps by lap distance' : 'Traces by lap distance' }), chooser]), traces, hint]),
    ]));

    let map = null;
    const stack = new STA.charts.TraceStack(traces, { onCursor: (i) => { if (map) map.setCursor(i, false); } });
    live.push(stack);
    stack.setData({ x: g.d, panels: tracePanels(p), corners: p.corners });
    if (md) { map = new STA.charts.TrackMap(mapBox, { onCursor: (i) => stack.setCursor(i, false) }); live.push(map); map.setData(md); }

    if (!p.corners.length) return;
    const rows = cornerRows(p), sp = (v) => A().speed(v).toFixed(1);
    const zoom = (c) => () => stack.setRange([Math.max(0, c.dStart - 150), Math.min(g.d[g.n - 1], c.dEnd + 120)]);
    const base = (r) => ({ name: r.c.name, dir: r.c.dir === 'L' ? 'Left' : 'Right', at: Math.round(r.c.dApex) + ' m', _click: zoom(r.c) });
    const brakeTxt = (st) => (st.brakeAt == null ? 'no braking' : Math.round(st.brakeAt) + ' m');
    let cols, data, note = 'Select a row to zoom the traces to that corner.';
    if (p.laps.length <= 2) {
      const Bn = p.b ? p.b.letter : '';
      let worst = null;
      data = rows.map((r) => {
        const dt = r.sb ? r.sb.time - r.sa.time : null;
        if (dt != null && (worst == null || Math.abs(dt) > Math.abs(worst.dt))) worst = { dt, name: r.c.name };
        return Object.assign(base(r), {
          aMin: sp(r.sa.min), bMin: r.sb ? sp(r.sb.min) : '', dMin: r.sb ? U.fmtDelta(A().speed(r.sb.min - r.sa.min), 1) : '',
          aBrake: brakeTxt(r.sa), bBrake: r.sb ? brakeTxt(r.sb) : '',
          dBrake: r.sb && r.sa.brakeAt != null && r.sb.brakeAt != null ? U.fmtDelta(r.sb.brakeAt - r.sa.brakeAt, 0) + ' m' : '',
          aT: r.sa.time.toFixed(3), bT: r.sb ? r.sb.time.toFixed(3) : '', dT: dt == null ? '' : U.fmtDelta(dt),
        });
      });
      const big = worst && p.b && Math.abs(worst.dt) >= 0.02;
      data.forEach((d) => { if (big && d.name === worst.name) d._cls = 'mark'; });
      if (big) note = 'Biggest difference: ' + worst.name + ' (' + U.fmtDelta(worst.dt) + ' s). ' + note;
      cols = [{ key: 'name', label: 'Corner' }, { key: 'dir', label: 'Turn' }, { key: 'at', label: 'Apex at', num: true },
        { key: 'aMin', label: R + ' min ' + A().speedUnit(), num: true }].concat(p.b ? [{ key: 'bMin', label: Bn + ' min', num: true }, { key: 'dMin', label: Bn + ' − ' + R, num: true }] : [],
        [{ key: 'aBrake', label: R + ' brakes at', num: true }], p.b ? [{ key: 'bBrake', label: Bn + ' brakes at', num: true }, { key: 'dBrake', label: Bn + ' − ' + R, num: true, title: 'Positive: ' + Bn + ' brakes later' }] : [],
        [{ key: 'aT', label: R + ' time in corner', num: true }], p.b ? [{ key: 'bT', label: Bn + ' time', num: true }, { key: 'dT', label: Bn + ' − ' + R + ' s', num: true }] : []);
    } else {
      let widest = null;
      data = rows.map((r) => {
        const times = r.stats.map((st) => st.time);
        let qi = 0; times.forEach((t, k) => { if (t < times[qi]) qi = k; });
        const spread = Math.max(...times) - Math.min(...times);
        if (widest == null || spread > widest.spread) widest = { spread, name: r.c.name };
        const o = Object.assign(base(r), { aMin: sp(r.sa.min), aBrake: brakeTxt(r.sa), aT: r.sa.time.toFixed(3), quick: p.laps[qi].letter + ' (' + sp(r.stats[qi].min) + ')', spread: spread.toFixed(3), _cell: {} });
        p.others.forEach((l, k) => { o['d' + k] = U.fmtDelta(r.stats[k + 1].time - r.sa.time); });
        return o;
      });
      data.forEach((d) => { if (widest && d.name === widest.name && widest.spread >= 0.02) d._cls = 'mark'; });
      if (widest && widest.spread >= 0.02) note = 'Widest spread between laps: ' + widest.name + ' (' + widest.spread.toFixed(3) + ' s). ' + note;
      cols = [{ key: 'name', label: 'Corner' }, { key: 'dir', label: 'Turn' }, { key: 'at', label: 'Apex at', num: true }, { key: 'aMin', label: R + ' min ' + A().speedUnit(), num: true },
        { key: 'aBrake', label: R + ' brakes at', num: true }, { key: 'aT', label: R + ' time in corner', num: true }]
        .concat(p.others.map((l, k) => ({ key: 'd' + k, label: l.letter + ' − ' + R + ' s', num: true })),
          [{ key: 'quick', label: 'Quickest lap (min ' + A().speedUnit() + ')' }, { key: 'spread', label: 'Spread s', num: true }]);
    }
    view().appendChild(h('section', { class: 'panel' }, [
      h('div', { class: 'panel-head' }, [h('h2', { text: 'Corner by corner' }), h('span', { class: 'h-note', text: note })]),
      table(cols, data),
      h('p', { class: 'hint', text: 'Corners are found from the lateral load on the reference lap\'s session and numbered in driving order (C1, C2 …). They will not always match the circuit\'s official turn numbers.' }),
    ]));
  }

  function renderMap() {
    const p = pair();
    if (!p) return view().appendChild(empty('Track map', 'Load a telemetry file to see the track and the line you drove.'));
    const g = p.a.grid, R = p.a.letter;
    if (!g.x) return view().appendChild(empty('No position data', 'This file does not contain position data, so a track map cannot be drawn.'));
    if (ui().mapView === '3d') return renderMap3d(p);
    const mode = ui().mapMode || 'speed';
    const mapBox = h('div', { class: 'mapbox big' }), readout = h('div', { class: 'readout' });
    const tm = STA.tyres.modeOf(p.a.session), useMode = (mode === 'gain' && !p.b) || (mode === 'tyres' && !tm) || (mode === 'ground' && !A().groundFor(p.a.session)) ? 'lines' : mode;
    const md = mapData(p, useMode);
    const ln = A().lineFor(p.a.session), lo = ui().lineOn || (ui().lineOn = { ref: false });
    const refPath = ln && ln.ref && ln.ref.path && ln.ref.corners.some((c) => c.quick) ? ln.ref.path : null;
    if (refPath && lo.ref) {
      md.lines.push({ name: 'quick', colorVar: '--muted', muted: true, x: refPath.x, y: refPath.y });
      md.legend.push({ swatches: [[STA.charts.css('--muted'), 'Your quickest passes']], label: 'Line' });
    }
    const lineBox = (key, label, can, why) => h('label', { class: 'check', title: can ? null : why }, [h('input', { type: 'checkbox', checked: can && !!lo[key], disabled: can ? null : true,
      onchange: (ev) => { lo[key] = ev.target.checked; render(); } }), label]);
    const lineTools = [
      lineBox('ref', 'Your quickest passes', !!refPath, !ln ? 'No corners or no position data in this run.' : 'Not enough passes yet: at least ' + STA.line.QUICK + ' per corner, from the runs of this car at this track.'),
    ];
    const modes = [['speed', 'Speed on lap ' + R], ['pedals', 'Throttle and brake on lap ' + R], ['gain', p.b ? 'Where laps ' + R + ' and ' + p.b.letter + ' gain time' : 'Where each lap gains time'],
      ['lines', p.laps.length > 2 ? 'All ' + p.laps.length + ' driven lines' : 'Driven lines']].concat(tm ? [['tyres', 'Tyre temperature on lap ' + R]] : []).concat(STA.ground.has(p.a.session) ? [['ground', 'Ground strikes on this run']] : []);
    const sel = h('select', { onchange: (ev) => { ui().mapMode = ev.target.value; render(); } }, modes.map(([v, t]) => h('option', { value: v, selected: v === useMode, disabled: v === 'gain' && !p.b, text: t })));
    const wheelSel = useMode === 'tyres' ? h('label', { class: 'mini' }, ['Tyre ', h('select', { onchange: (ev) => { ui().tyreWheel = ev.target.value === 'hot' ? 'hot' : +ev.target.value; render(); } },
      [['hot', 'Hottest at each point']].concat(STA.WHEELS.map((w, i) => [i, STA.tyres.WHEEL_TEXT[w].replace(/^./, (c) => c.toUpperCase())])).map(([v, t]) => h('option', { value: v, selected: String(v) === String(ui().tyreWheel == null ? 'hot' : ui().tyreWheel), text: t })))]) : null;
    const endSel = useMode === 'ground' ? h('label', { class: 'mini' }, ['End ', h('select', { onchange: (ev) => { ui().groundEnd = ev.target.value; render(); } },
      [['either', 'Either end'], ['front', 'Front'], ['rear', 'Rear']].map(([v, t]) => h('option', { value: v, selected: v === groundEnd(), text: t })))]) : null;
    const tw = STA.tyres.windowFor(p.a.session.meta.sim, p.a.session.meta.car, p.a.session.meta.carClass);
    const tyreHint = useMode !== 'tyres' ? null : h('p', { class: 'hint', text: tm === 'window'
      ? 'Window ' + tw.lo + '–' + tw.hi + ' °C' + (tw.mine ? ', the one you set for this car.' : ', ' + STA.tyres.sourceText(tw) + '. Set your own for this car on the Driving technique tab.') + ' Le Mans Ultimate\'s tyre temperatures change slowly, so short spikes do not show.'
      : 'iRacing\'s surface temperatures read well under the readings it takes in the pits, so each tyre is compared with its own average over the lap: red is where it heats up. Whether the tyres sit in their window is on the Driving technique tab.' });
    let map = null;
    view().appendChild(h('section', { class: 'panel map-full' }, [
      h('div', { class: 'panel-head' }, [h('h2', { text: p.a.session.trackName }),
        h('div', { class: 'tools' }, [mapViewSwitch('2d'), h('label', { class: 'mini' }, ['Colour the line by ', sel]), wheelSel, endSel, ...lineTools, h('button', { class: 'btn ghost', type: 'button', text: 'Reset view', onclick: () => map && map.resetView() })])]),
      h('div', { class: 'map-split' }, [useMode === 'ground' ? h('div', { class: 'map-main' }, [mapBox, readout]) : mapBox, h('div', { class: 'map-side' + (useMode === 'ground' ? ' wide' : '') }, [legendEl(md.legend), tyreHint, useMode === 'ground' ? groundPanel(p.a.session) : readout,
        mapSource(p.a.session),
        h('p', { class: 'hint', text: 'Scroll to zoom, drag to move, double-click to fit. Move over the line to read the values at that point.' })])]),
    ]));
    const cols = p.laps.slice(0, 6);
    const tyreCache = new Map(), tyreAt = (l, w) => { const k = l.slot + '|' + w; if (!tyreCache.has(k)) tyreCache.set(k, l.grid.tyreTempM ? STA.tyres.surface(l.grid, w) : null); return tyreCache.get(k); };
    const midCache = new Map(), midAt = (l, axle) => { const k = l.slot + '|' + axle; if (!midCache.has(k)) { const m = STA.ground.gridHeights(l.grid, axle); midCache.set(k, m ? S().onGrid(g, l.grid, m) : null); } return midCache.get(k); };
    const showAt = (i) => {
      if (i < 0) { readout.innerHTML = '<p class="empty">Move over the line to read values.</p>'; return; }
      const c = p.corners.find((c) => i >= c.a && i <= c.b);
      const row = (label, f) => '<tr><th>' + label + '</th>' + cols.map((l) => '<td class="num">' + f(l) + '</td>').join('') + '</tr>';
      const at = (l, name) => { const arr = l.on(name); return arr ? arr[i] : NaN; };
      let html = '<table class="data kv"><thead><tr><th>' + Math.round(g.d[i]) + ' m' + (c ? ', ' + c.name : '') + '</th>' + cols.map((l) => '<th class="num"><i class="sw" style="background:var(' + l.colorVar + ')"></i>' + l.letter + '</th>').join('') + '</tr></thead><tbody>';
      html += row('Speed, ' + A().speedUnit(), (l) => U.fmt(A().speed(at(l, 'speed')), 1));
      html += row('Throttle, %', (l) => U.fmt(at(l, 'throttle') * 100, 0));
      html += row('Brake, %', (l) => U.fmt(at(l, 'brake') * 100, 0));
      if (g.gear) html += row('Gear', (l) => U.fmt(at(l, 'gear'), 0));
      if (g.latG) html += row('Lateral G', (l) => U.fmt(at(l, 'latG'), 2));
      if (useMode === 'tyres') for (let w = 0; w < 4; w++) html += row(STA.WHEELS[w] + ' tyre, °C', (l) => { const sm = tyreAt(l, w); return sm ? U.fmt(sm[i], 0) : ''; });
      if (useMode === 'ground') for (const [axle, name] of [['front', 'Front'], ['rear', 'Rear']]) html += row(name + ' height, mm', (l) => { const m = midAt(l, axle); return m ? U.fmt(m[i], 1) : ''; });
      html += row('Lap time so far, s', (l) => U.fmt(g.t[i] + (l.delta ? l.delta[i] : 0), 3));
      if (p.b) html += row('Gap to lap ' + R + ', s', (l) => (l.delta ? U.fmtDelta(l.delta[i]) : ''));
      readout.innerHTML = html + '</tbody></table>' + (p.laps.length > cols.length ? '<p class="hint">Showing the first ' + cols.length + ' of ' + p.laps.length + ' laps.</p>' : '');
    };
    map = new STA.charts.TrackMap(mapBox, { onCursor: showAt }); live.push(map);
    map.setData(md); showAt(-1);
  }

  function mapViewSwitch(now) {
    return h('div', { class: 'seg', role: 'group', 'aria-label': 'Map view' }, [['2d', 'Flat map'], ['3d', '3D']].map(([v, t]) =>
      h('button', { class: 'seg-btn' + (v === now ? ' on' : ''), type: 'button', 'aria-pressed': v === now ? 'true' : 'false', text: t, onclick: () => { if (v !== now) { ui().mapView = v; render(); } } })));
  }

  function renderMap3d(p) {
    const g = p.a.grid, R = p.a.letter, s = p.a.session, u = ui();
    const sc = STA.view3d.sceneOf(g), flat = !sc || !sc.z;
    const box = h('div', { class: 'mapbox big' }), readout = h('div', { class: 'readout' }), traces = h('div', { class: 'traces' });
    const wallOpts = [[0.6, 'Low'], [1, 'Medium'], [1.6, 'High'], [2.5, 'Very high']];
    const exagOpts = [[1, 'True to life'], [2, 'Twice'], [4, 'Four times'], [8, 'Eight times']];
    const wallMul = u.wall3d || 1, exag = flat ? 1 : (u.exag3d || 2);
    let t3d = null;
    const wallSel = h('select', { onchange: (ev) => { u.wall3d = +ev.target.value; t3d.setOptions({ wallMul: u.wall3d }); note.textContent = wallNote(); } },
      wallOpts.map(([v, t]) => h('option', { value: v, selected: v === wallMul, text: t })));
    const exagSel = h('select', { disabled: flat, title: flat ? 'This recording has no height data' : '', onchange: (ev) => { u.exag3d = +ev.target.value; t3d.setOptions({ exag: u.exag3d }); } },
      flat ? [h('option', { text: 'Flat (no height data)' })] : exagOpts.map(([v, t]) => h('option', { value: v, selected: v === exag, text: t })));
    const wallNote = () => 'Full pedal is a wall ' + Math.round(STA.view3d.wallMetres(sc) * (u.wall3d || 1)) + ' m high.';
    const note = h('p', { class: 'hint', text: sc ? wallNote() : '' });
    const css = STA.charts.css;
    const heightText = flat
      ? (s.meta.sim === 'lmu' && !s.meta.live ? 'Le Mans Ultimate\'s own recording has no height data, so the track is drawn flat. Runs from the LMU lap recorder have it.' : 'This recording has no height data, so the track is drawn flat.')
      : 'Height from the recording: ' + Math.round(sc.zRange) + ' m from the lowest to the highest point of the lap' + (exag > 1 ? ', shown ' + (exagOpts.find((o) => o[0] === exag) || [0, exag + ' times'])[1].toLowerCase() + ' as steep.' : '.');
    view().appendChild(h('section', { class: 'panel map-full' }, [
      h('div', { class: 'panel-head' }, [h('h2', { text: s.trackName + ', lap ' + R + ' in 3D' }),
        h('div', { class: 'tools' }, [mapViewSwitch('3d'), h('label', { class: 'mini' }, ['Wall height ', wallSel]), h('label', { class: 'mini' }, ['Steepness ', exagSel]),
          h('button', { class: 'btn ghost', type: 'button', text: 'From above', onclick: () => t3d && t3d.topDown() }),
          h('button', { class: 'btn ghost', type: 'button', text: 'Reset view', onclick: () => t3d && t3d.resetView() })])]),
      h('div', { class: 'map-split' }, [box, h('div', { class: 'map-side' }, [
        legendEl([{ swatches: [[css('--brk'), 'Brake'], [css('--thr'), 'Throttle'], [css('--muted'), 'Neither']], label: 'Lap ' + R + ': wall height is the pedal' }]), note, readout,
        h('p', { class: 'hint', text: heightText }),
        h('p', { class: 'hint', text: 'Drag to turn the view, right-drag or Shift-drag to move it, scroll to zoom. Click the line to turn around that point, double-click to start again. With the view selected, the arrow keys turn it and + and − zoom.' })])]),
    ]));
    const laps = p.laps.length > 1 ? p.laps.length + ' laps' : 'Lap ' + R;
    view().appendChild(h('section', { class: 'panel' }, [h('div', { class: 'panel-head' }, [h('h2', { text: laps + ' by lap distance' }), h('span', { class: 'h-note', text: 'Move over the traces to find the same point in 3D.' })]), traces]));

    const cols = p.laps.slice(0, 6);
    const showAt = (i) => {
      if (i < 0) { readout.innerHTML = '<p class="empty">Move over the line or the traces to read values.</p>'; return; }
      const c = p.corners.find((c) => i >= c.a && i <= c.b);
      const row = (label, f) => '<tr><th>' + label + '</th>' + cols.map((l) => '<td class="num">' + f(l) + '</td>').join('') + '</tr>';
      const at = (l, name) => { const arr = l.on(name); return arr ? arr[i] : NaN; };
      let html = '<table class="data kv"><thead><tr><th>' + Math.round(g.d[i]) + ' m' + (c ? ', ' + c.name : '') + '</th>' + cols.map((l) => '<th class="num"><i class="sw" style="background:var(' + l.colorVar + ')"></i>' + l.letter + '</th>').join('') + '</tr></thead><tbody>';
      html += row('Brake, %', (l) => U.fmt(at(l, 'brake') * 100, 0));
      html += row('Throttle, %', (l) => U.fmt(at(l, 'throttle') * 100, 0));
      html += row('Speed, ' + A().speedUnit(), (l) => U.fmt(A().speed(at(l, 'speed')), 1));
      if (g.gear) html += row('Gear', (l) => U.fmt(at(l, 'gear'), 0));
      if (g.z && !flat) html += row('Height above lowest point, m', (l) => U.fmt(at(l, 'z') - sc.zMin, 1));
      readout.innerHTML = html + '</tbody></table>';
    };
    let stack = null;
    t3d = new STA.charts.Track3D(box, { onCursor: (i) => { showAt(i); if (stack) stack.setCursor(i, false); }, onView: (v) => { u.cam3d = { key: s.id + '|' + p.a.lap.idx, v }; } });
    live.push(t3d);
    t3d.setOptions({ wallMul, exag });
    const keep = u.cam3d && u.cam3d.key === s.id + '|' + p.a.lap.idx ? u.cam3d.v : null;
    t3d.setData({ grid: g, corners: p.corners.map((c) => ({ name: c.name, i: c.apex })), label: 'Lap ' + R + ' at ' + s.trackName }, keep);
    stack = new STA.charts.TraceStack(traces, { onCursor: (i) => { t3d.setCursor(i, false); showAt(i); } });
    live.push(stack);
    const on = { speed: true, throttle: true, brake: true };
    const saved = u.channels; u.channels = on;
    try { stack.setData({ x: g.d, panels: tracePanels(p), corners: p.corners }); } finally { u.channels = saved; }
    showAt(-1);
  }

  function lapStats(session) {
    if (session._lapStats) return session._lapStats;
    const out = [];
    for (const l of session.laps) {
      if (!l.complete) { out.push({ lap: l }); continue; }
      const g = S().lapGrid(session, l);
      let tot = 0, wot = 0, brk = 0, thr = 0, vmax = 0, vmin = Infinity, gl = 0, gb = 0;
      for (let i = 1; i < g.n; i++) {
        const dt = g.t[i] - g.t[i - 1]; if (!(dt > 0)) continue;
        tot += dt; thr += g.throttle[i] * dt; if (g.throttle[i] > 0.95) wot += dt; if (g.brake[i] > 0.1) brk += dt;
        if (g.speed[i] > vmax) vmax = g.speed[i]; if (g.speed[i] < vmin) vmin = g.speed[i];
        if (g.latG && Math.abs(g.latG[i]) > gl) gl = Math.abs(g.latG[i]); if (g.longG && -g.longG[i] > gb) gb = -g.longG[i];
      }
      out.push({ lap: l, vmax, vmin, thr: tot ? thr / tot : 0, wot: tot ? wot / tot : 0, brk: tot ? brk / tot : 0, gl, gb,
        fuel: g.fuel ? g.fuel[0] - g.fuel[g.n - 1] : null });
    }
    session._lapStats = out;
    return out;
  }

  function renderTables() {
    const s = A().active(), p = pair();
    if (!s) return view().appendChild(empty('Telemetry tables', 'Load a telemetry file to see lap, corner and sample tables. Every table can be saved as CSV.'));
    const which = ui().table || 'laps';
    const tabs = [['laps', 'Laps'], ['corners', 'Corners'], ['samples', 'Samples along the lap'], ['car', 'Tyres, brakes and ride height']];
    let cols = [], rows = [], note = '', extra = null, csvName = which;
    const sp = (v) => (U.isNum(v) && isFinite(v) ? A().speed(v).toFixed(1) : '');
    if (which === 'laps') {
      const best = s.bestLap ? s.bestLap.time : null;
      cols = [{ key: 'n', label: 'Lap', num: true }, { key: 'time', label: 'Time', num: true }, { key: 'gap', label: 'Gap to best', num: true },
        { key: 's1', label: 'Sector 1', num: true }, { key: 's2', label: 'Sector 2', num: true }, { key: 's3', label: 'Sector 3', num: true },
        { key: 'vmax', label: 'Top ' + A().speedUnit(), num: true }, { key: 'vmin', label: 'Slowest', num: true }, { key: 'wot', label: 'Full throttle %', num: true },
        { key: 'brk', label: 'Braking %', num: true }, { key: 'gl', label: 'Peak lateral g', num: true }, { key: 'gb', label: 'Peak braking g', num: true },
        { key: 'fuel', label: 'Fuel used', num: true }, { key: 'status', label: 'Status' }];
      rows = lapStats(s).map((r) => {
        const l = r.lap;
        return { n: l.num, time: l.complete ? U.fmtLap(l.time) : '–', gap: l.complete && l.valid && best != null ? (l.time === best ? 'best' : U.fmtDelta(l.time - best)) : '',
          s1: l.s1 ? l.s1.toFixed(3) : '', s2: l.s2 ? l.s2.toFixed(3) : '', s3: l.s3 ? l.s3.toFixed(3) : '',
          vmax: sp(r.vmax), vmin: sp(r.vmin), wot: r.wot != null ? (r.wot * 100).toFixed(0) : '', brk: r.brk != null ? (r.brk * 100).toFixed(0) : '',
          gl: r.gl ? r.gl.toFixed(2) : '', gb: r.gb ? r.gb.toFixed(2) : '', fuel: U.isNum(r.fuel) ? r.fuel.toFixed(2) : '',
          status: !l.complete ? (l.note || 'partial') : l.pit ? 'pit lane' : !l.valid ? (l.note || 'not counted') : (l.note || 'timed'),
          _cls: s.bestLap && l.idx === s.bestLap.idx ? 'mark' : !l.complete || !l.valid ? 'dim' : '' };
      });
      note = s.meta.sim === 'iracing' ? 'iRacing does not write sector times to the telemetry file, so the sector columns are empty for iRacing sessions.' : '';
    } else if (which === 'corners') {
      if (!p || !p.corners.length) note = 'Corners need at least one complete lap in the reference lap\'s session.';
      else {
        const add = (k, label) => [{ key: 'a' + k, label: p.a.letter + ' ' + label, num: true }].concat(p.b ? [{ key: 'b' + k, label: p.b.letter + ' ' + label, num: true }] : []);
        cols = [{ key: 'name', label: 'Corner' }, { key: 'dir', label: 'Turn' }, { key: 'band', label: 'Type' }, { key: 'from', label: 'From m', num: true }, { key: 'to', label: 'To m', num: true }]
          .concat(add('In', 'entry ' + A().speedUnit()), add('Min', 'min'), add('Out', 'exit'), add('G', 'peak g'), add('Brk', 'brake point m'), add('Thr', 'full throttle at m'), add('T', 'time s'), p.b ? [{ key: 'dT', label: p.b.letter + ' − ' + p.a.letter + ' s', num: true }] : []);
        rows = cornerRows(p).map((r) => {
          const o = { name: r.c.name, dir: r.c.dir === 'L' ? 'Left' : 'Right', band: r.c.band === 'low' ? 'slow' : r.c.band === 'high' ? 'fast' : 'medium', from: Math.round(r.c.dStart), to: Math.round(r.c.dEnd) };
          for (const [k, st] of [['a', r.sa], ['b', r.sb]]) {
            if (!st) continue;
            o[k + 'In'] = sp(st.entry); o[k + 'Min'] = sp(st.min); o[k + 'Out'] = sp(st.exit); o[k + 'G'] = st.peakG.toFixed(2);
            o[k + 'Brk'] = st.brakeAt == null ? '' : Math.round(st.brakeAt); o[k + 'Thr'] = st.throttleAt == null ? '' : Math.round(st.throttleAt); o[k + 'T'] = st.time.toFixed(3);
          }
          if (r.sb) o.dT = U.fmtDelta(r.sb.time - r.sa.time);
          return o;
        });
      }
    } else if (which === 'samples') {
      if (!p) note = 'Add a lap to the overlay to list its samples.';
      else {
        const stepM = ui().sampleStep || 25, g = p.a.grid, every = Math.max(1, Math.round(stepM / g.step));
        extra = h('label', { class: 'mini' }, ['One row every ', h('select', { onchange: (ev) => { ui().sampleStep = +ev.target.value; render(); } }, [5, 10, 25, 50, 100].map((v) => h('option', { value: v, selected: v === stepM, text: v + ' m' })))]);
        const chans = [['speed', 'Speed ' + A().speedUnit(), (v) => sp(v)], ['throttle', 'Throttle %', (v) => U.fmt(v * 100, 0)], ['brake', 'Brake %', (v) => U.fmt(v * 100, 0)],
          ['steer', 'Steering', (v) => U.fmt(v, 1)], ['gear', 'Gear', (v) => U.fmt(v, 0)], ['rpm', 'RPM', (v) => U.fmt(v, 0)], ['latG', 'Lat g', (v) => U.fmt(v, 2)], ['longG', 'Long g', (v) => U.fmt(v, 2)]].filter((c) => g[c[0]]);
        const LA = p.a.letter, LB = p.b ? p.b.letter : '';
        cols = [{ key: 'd', label: 'Distance m', num: true }, { key: 'c', label: 'Corner' }, { key: 'ta', label: LA + ' time s', num: true }];
        for (const c of chans) cols.push({ key: 'a' + c[0], label: LA + ' ' + c[1], num: true });
        if (p.b) { cols.push({ key: 'dt', label: LB + ' − ' + LA + ' s', num: true }); for (const c of chans) cols.push({ key: 'b' + c[0], label: LB + ' ' + c[1], num: true }); }
        const bArr = {}; if (p.b) for (const c of chans) bArr[c[0]] = p.onA(c[0]);
        for (let i = 0; i < g.n; i += every) {
          const cn = p.corners.find((c) => i >= c.a && i <= c.b);
          const o = { d: Math.round(g.d[i]), c: cn ? cn.name : '', ta: U.fmt(g.t[i], 3) };
          for (const c of chans) { o['a' + c[0]] = c[2](g[c[0]][i]); if (p.b && bArr[c[0]]) o['b' + c[0]] = c[2](bArr[c[0]][i]); }
          if (p.b) o.dt = U.fmtDelta(p.delta[i]);
          rows.push(o);
        }
        csvName = 'samples-' + stepM + 'm';
      }
    } else {
      const { an } = A().analysisFor(s);
      cols = [{ key: 'k', label: 'Reading' }, { key: 'FL', label: 'Front left', num: true }, { key: 'FR', label: 'Front right', num: true }, { key: 'RL', label: 'Rear left', num: true }, { key: 'RR', label: 'Rear right', num: true }];
      const four = (label, f) => { const o = { k: label }; STA.WHEELS.forEach((w, i) => { o[w] = f(i); }); return o; };
      if (an.tyres) {
        const t = an.tyres.rows;
        rows.push(four('Tyre inner edge, °C', (i) => U.fmt(t[i].inner, 0)), four('Tyre middle, °C', (i) => U.fmt(t[i].mid, 0)), four('Tyre outer edge, °C', (i) => U.fmt(t[i].outer, 0)),
          four('Inner minus outer, °C', (i) => U.fmtDelta(t[i].spread, 0)));
        if (t[0].press != null) rows.push(four('Hot pressure, kPa', (i) => U.fmt(t[i].press, 1)));
        note = an.tyres.note;
      }
      if (an.brakes) rows.push(four('Peak brake temperature, °C', (i) => U.fmt(an.brakes.peak[i], 0)));
      if (an.ride) rows.push({ k: 'Lowest ride height above 72 km/h, mm', FL: U.fmt(an.ride.frontMinMm, 1), FR: '(front axle)', RL: U.fmt(an.ride.rearMinMm, 1), RR: '(rear axle)' });
      if (!rows.length) note = 'This file has no tyre, brake or ride-height channels.';
      else note = 'From laps ' + an.lapNums.join(', ') + '. ' + note;
    }
    view().appendChild(h('section', { class: 'panel' }, [
      h('div', { class: 'panel-head' }, [
        h('div', { class: 'seg', role: 'tablist' }, tabs.map(([v, t]) => h('button', { class: 'seg-btn' + (v === which ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': v === which ? 'true' : 'false', text: t, onclick: () => { ui().table = v; render(); } }))),
        h('div', { class: 'tools' }, [extra, rows.length ? h('button', { class: 'btn ghost', type: 'button', text: 'Save table as CSV', onclick: () => download(csvName + '.csv', U.csv([cols.map((c) => c.label)].concat(rows.map((r) => cols.map((c) => r[c.key]))))) }) : null]),
      ]),
      rows.length ? table(cols, rows, { tall: true }) : null,
      note ? h('p', { class: 'hint', text: note }) : null,
      p && p.laps.length > 2 && (which === 'corners' || which === 'samples') ? h('p', { class: 'hint', text: 'This table shows the reference lap ' + p.a.letter + ' and lap ' + p.b.letter + '. The other ' + (p.laps.length - 2) + ' overlaid laps are in the Lap comparison traces and its corner table.' }) : null,
    ]));
  }

  function libWeather(e, summaries) {
    const sm = e.sessionId ? (summaries || []).find((x) => x.id === e.sessionId) : null, w = A().weatherOf(sm && sm.weather);
    return w.known && w.category !== 'unknown' ? w.label : '';
  }

  function outlineSvg(m, big) {
    const o = m.outline; if (!o) return null;
    const [x0, x1] = U.minMax(o.x), [y0, y1] = U.minMax(o.y), size = big ? 420 : 44, pad = big ? 22 : 3, k = (size - 2 * pad) / Math.max(1, x1 - x0, y1 - y0), n = o.x.length;
    const X = (v) => +(pad + (v - x0) * k).toFixed(1), Y = (v) => +(pad + (y1 - v) * k).toFixed(1), w = Math.round((x1 - x0) * k + 2 * pad), t = Math.round((y1 - y0) * k + 2 * pad);
    const pts = (f0, f1) => { const out = []; for (let i = Math.floor(f0 * n); i <= Math.ceil(f1 * n); i++) out.push(X(o.x[i % n]) + ',' + Y(o.y[i % n])); return out.join(' '); };
    const parts = ['<polyline class="tm-line" points="' + pts(0, 1) + '"/>'].concat(m.corners.map((c) => '<polyline class="tm-corner" points="' + pts(c.f0, c.f1) + '"/>'));
    if (big) m.corners.forEach((c, i) => { const q = Math.round(c.fa * n) % n, r = (q + n - 2) % n, s = (q + 2) % n, dx = o.x[s] - o.x[r], dy = o.y[s] - o.y[r], l = Math.hypot(dx, dy) || 1, side = c.dir === 'L' ? 1 : -1;
      parts.push('<text class="tm-name" text-anchor="middle" x="' + (X(o.x[q]) + (side * dy / l) * 13).toFixed(1) + '" y="' + (Y(o.y[q]) + (side * dx / l) * 13 + 4).toFixed(1) + '">C' + (i + 1) + '</text>'); });
    return h('span', { class: big ? 'tm-big' : 'tm-small', html: '<svg viewBox="0 0 ' + w + ' ' + t + '" width="' + w + '" height="' + t + '" role="img" aria-label="Map of ' + U.esc(m.track) + '">' + parts.join('') + '</svg>' });
  }

  const cornerCount = (m) => m.corners.length + ' corners' + (m.turns ? ' (iRacing lists ' + m.turns + ' turns)' : '');

  function mapSource(s) {
    const m = STA.tracks.get(s);
    return m ? h('p', { class: 'hint map-source' }, [cornerCount(m).replace(/^./, (c) => c.toUpperCase()) + ' from this device\'s map of the track, the same for every run here. ',
      h('button', { class: 'link', type: 'button', text: 'All track maps', onclick: () => { ui().mapOpen = m.id; A().state.tab = 'library'; A().renderAll(); const el = document.getElementById('track-maps'); if (el) el.scrollIntoView(); } })]) : null;
  }

  function trackMapsPanel() {
    const maps = STA.tracks.list(); if (!maps.length) return null;
    const q = U.slug(ui().mapFind || ''), openIds = new Set(A().state.sessions.map((s) => s.mapId));
    const rows = maps.filter((m) => !q || U.slug(m.track).indexOf(q) >= 0).map((m) => {
      const open = ui().mapOpen === m.id, cars = Object.values(m.cars), live = openIds.has(m.id);
      return h('div', { class: 'combo' + (open ? ' open' : '') }, [
        h('div', { class: 'combo-row tm-row' }, [
          outlineSvg(m) || h('span', {}),
          h('span', { class: 'combo-track', text: m.track }),
          h('span', { class: 'combo-meta', text: A().simName(m.sim) + ' · ' + (m.length / 1000).toFixed(2) + ' km' }),
          h('span', { class: 'combo-meta', text: cornerCount(m) }),
          h('span', { class: 'combo-acts' }, [
            h('button', { class: 'link', type: 'button', text: open ? 'Hide map' : 'Show map', 'aria-expanded': open ? 'true' : 'false', 'aria-label': (open ? 'Hide' : 'Show') + ' the map of ' + m.track, onclick: () => { ui().mapOpen = open ? null : m.id; render(); } }),
            h('button', { class: 'link', type: 'button', text: live ? 'Rebuild' : 'Forget', 'aria-label': (live ? 'Rebuild' : 'Forget') + ' the map of ' + m.track, title: live ? 'Builds the map again from the runs that are open now.' : 'Removes this map. It is built again when you open a run at this track.', onclick: () => A().rebuildMap(m.id) }),
          ]),
        ]),
        open ? h('div', { class: 'tm-open' }, [outlineSvg(m, true), h('div', {}, [
          table([{ key: 'name', label: 'Corner' }, { key: 'dir', label: 'Turns' }, { key: 'from', label: 'From, m', num: true }, { key: 'to', label: 'To, m', num: true }, { key: 'deg', label: 'Angle, °', num: true }]
            .concat(cars.map((c, k) => ({ key: 'v' + k, label: 'Slowest, ' + c.name + ', ' + A().speedUnit(), num: true }))),
          m.corners.map((c, i) => Object.assign({ name: 'C' + (i + 1), dir: c.dir === 'L' ? 'Left' : 'Right', from: Math.round(c.f0 * m.length), to: Math.round(c.f1 * m.length), deg: c.deg }, Object.fromEntries(cars.map((c2, k) => ['v' + k, A().speed(c2.kmh[i] / 3.6).toFixed(0)]))))),
          h('p', { class: 'hint', text: 'Built from ' + m.laps + (m.laps === 1 ? ' lap' : ' laps') + ' in ' + m.from + '.' + (m.laps < STA.tracks.SETTLED_LAPS ? ' A run with more laps will replace it.' : '') }),
        ])]) : null,
      ]);
    });
    return h('section', { class: 'panel', id: 'track-maps' }, [
      h('div', { class: 'panel-head' }, [h('h2', { text: 'Track maps on this device' }), h('div', { class: 'tools' }, [maps.length > 6 ? h('input', { type: 'search', class: 'text', placeholder: 'Find a track', 'aria-label': 'Find a track map', value: ui().mapFind || '', onchange: (ev) => { ui().mapFind = ev.target.value; render(); } }) : null])]),
      h('p', { class: 'hint', text: 'One map per track, stored by track name. Every lap of every run there uses the same corners, so C5 is always the same corner. The numbers are the app\'s own and can differ from the official turn numbers.' }),
      ...(rows.length ? rows : [h('p', { class: 'empty', text: 'No stored map matches that name.' })]),
    ]);
  }

  function renderLibrary() {
    const st = A().state, L = st.lib, F = STA.folders;
    const tree = F.tree(L.entries, st.summaries), combos = [];
    for (const sim of tree) for (const car of sim.cars) for (const t of car.tracks) combos.push(t);
    const runsText = (t) => t.runs.length + (t.runs.length === 1 ? ' run' : ' runs') + (t.unopened ? ', ' + t.unopened + ' new' : '');
    const openKeys = new Set(st.sessions.map((s) => s.meta.fileKey).filter(Boolean));

    if (!L.folders.length) {
      view().appendChild(h('div', { class: 'blank' }, [
        h('h2', { text: 'Add your telemetry folders' }),
        h('p', { text: 'Point the app at the folders the sims record into. It sorts every run by sim, car and track, finds new runs by itself, and reopens a car and track the way you left it.' }),
        h('p', { class: 'hint', text: 'iRacing: Documents\\iRacing\\telemetry. Le Mans Ultimate: the game\'s UserData\\Telemetry folder. Nothing is copied or uploaded.' }),
        h('div', { class: 'actions centre' }, [h('button', { class: 'btn', type: 'button', text: 'Add a telemetry folder', onclick: () => A().addFolder() })]),
        F.supported() ? null : h('p', { class: 'hint', text: 'This browser can read a folder for one visit only. Chrome and Edge can remember it.' }),
      ]));
      const tm = trackMapsPanel(); if (tm) view().appendChild(tm);
      return;
    }

    const last = combos.find((t) => t.key === F.resume.last());
    if (last) {
      const saved = F.resume.get(last.key) || {};
      view().appendChild(h('section', { class: 'panel resume' }, [
        h('div', {}, [
          h('h2', { text: 'Pick up where you left off' }),
          h('p', { class: 'resume-what' }, [A().simName(last.sim) + ' · ', h('b', { text: last.car }), ' · ', h('b', { text: last.track })]),
          h('p', { class: 'hint', text: runsText(last) + (last.best ? ' · best ' + U.fmtLap(last.best) : '') + (saved.at ? ' · last open ' + A().whenText(saved.at) : '') }),
        ]),
        h('button', { class: 'btn', type: 'button', text: 'Continue', onclick: () => A().openCombo(last.key) }),
      ]));
    }

    if (!combos.length) view().appendChild(h('section', { class: 'panel' }, [h('p', { class: 'empty', text: L.busy ? 'Indexing the folder…' : 'No recordings found in the folders below yet.' })]));
    for (const sim of tree) {
      view().appendChild(h('section', { class: 'panel' }, [
        h('h2', { text: A().simName(sim.sim) }),
      ].concat(sim.cars.map((car) => h('div', { class: 'libcar' }, [
        h('h3', {}, [car.car, car.carClass ? h('span', { class: 'tag', text: car.carClass }) : null]),
      ].concat(car.tracks.map((t) => {
        const open = ui().libOpen === t.key;
        return h('div', { class: 'combo' + (open ? ' open' : '') }, [
          h('div', { class: 'combo-row' }, [
            h('span', { class: 'combo-track', text: t.track }),
            h('span', { class: 'combo-meta', text: runsText(t) }),
            h('span', { class: 'combo-meta', text: 'last ' + A().whenText(t.last) }),
            h('span', { class: 'combo-best num', text: t.best ? U.fmtLap(t.best) : '–' }),
            h('span', { class: 'combo-acts' }, [
              h('button', { class: 'link', type: 'button', text: open ? 'Hide runs' : 'Runs', 'aria-expanded': open ? 'true' : 'false', onclick: () => { ui().libOpen = open ? null : t.key; render(); } }),
              h('button', { class: 'btn small', type: 'button', text: 'Open', 'aria-label': 'Open ' + car.car + ' at ' + t.track, onclick: () => A().openCombo(t.key) }),
            ]),
          ]),
          open ? h('div', { class: 'combo-runs' }, t.runs.map((e) => h('div', { class: 'run-row' }, [
            h('span', { class: 'num', text: A().whenText(e.recordedAt) }),
            h('span', { class: 'run-file', text: (e.setupName ? e.setupName + ' · ' : '') + e.name, title: e.path }),
            h('span', { class: 'combo-meta run-weather', text: libWeather(e, st.summaries) }),
            h('span', { class: 'combo-meta', text: openKeys.has(e.id) ? 'open now' : e.sessionId ? '' : 'new' }),
            h('span', { class: 'combo-best num', text: e.bestLap ? U.fmtLap(e.bestLap) : '–' }),
            h('button', { class: 'link', type: 'button', text: 'Open this run', onclick: () => A().openCombo(t.key, e.id) }),
          ]))) : null,
        ]);
      })))))));
    }

    const tmPanel = trackMapsPanel(); if (tmPanel) view().appendChild(tmPanel);
    const state = { ready: '', locked: 'needs your OK to be read again', offline: 'picked for one visit: pick it again to open its files' };
    const count = (id) => L.entries.filter((e) => e.folderId === id && e.kind === 'run' && !e.error).length;
    const bad = L.entries.filter((e) => e.error);
    view().appendChild(h('section', { class: 'panel' }, [
      h('h2', { text: 'Folders' }),
      h('ul', { class: 'plain folders' }, L.folders.map((f) => h('li', {}, [
        h('b', { text: f.name }), ' · ' + count(f.id) + ' recordings' + (f.lastScan ? ' · checked ' + A().whenText(f.lastScan) : '') + (state[f.state] ? ' · ' + state[f.state] : '') + ' ',
        f.state === 'offline' ? h('button', { class: 'link', type: 'button', text: 'Pick it again', onclick: () => A().addFolder() })
          : h('button', { class: 'link', type: 'button', text: f.state === 'locked' ? 'Allow and rescan' : 'Rescan', onclick: () => A().scanLib(true, f.id) }),
        ' ', h('button', { class: 'link', type: 'button', text: 'Remove', 'aria-label': 'Remove folder ' + f.name, title: 'Stops watching this folder. Your files, setups and session history are not touched.', onclick: () => A().removeFolder(f.id) }),
      ]))),
      h('div', { class: 'actions' }, [h('button', { class: 'btn ghost', type: 'button', text: 'Add another folder', onclick: () => A().addFolder() })]),
      h('p', { class: 'hint', text: 'New recordings are picked up when you open the app or come back to its window. ' + (F.supported() ? 'After a browser restart, it may ask once to read a folder again.' : 'This browser can read a folder for one visit only; Chrome and Edge can remember it.') }),
      bad.length ? more('lib-bad', bad.length + (bad.length === 1 ? ' file could not be read' : ' files could not be read'), [h('ul', { class: 'plain' }, bad.slice(0, 30).map((e) => h('li', {}, [h('b', { text: e.name + ': ' }), e.error])))]) : null,
    ]));
  }

  function more(key, summary, children, opts) {
    opts = opts || {};
    const open = ui().open || (ui().open = {});
    const isOpen = key in open ? !!open[key] : !!opts.open;
    const sum = summary instanceof Node || Array.isArray(summary) ? h('summary', { 'aria-label': opts.label || null }, summary) : h('summary', { text: summary, 'aria-label': opts.label || null });
    return h('details', { class: 'more' + (opts.cls ? ' ' + opts.cls : ''), id: opts.id || null, open: isOpen, ontoggle: (ev) => { open[key] = ev.target.open; } }, [sum].concat(children));
  }
  const lower = (t) => String(t || '').replace(/\.$/, '').replace(/^./, (c) => c.toLowerCase());
  const upper = (t) => String(t || '').replace(/^./, (c) => c.toUpperCase());
  const capped = (list, n, sep) => list.slice(0, n).join(sep || ', ') + (list.length > n ? ' +' + (list.length - n) + ' more' : '');
  const minutesFor = (laps, lapTime) => { const m = Math.max(1, Math.ceil((laps * lapTime) / 60)); return 'about ' + m + (m === 1 ? ' minute' : ' minutes'); };
  function runOf(s) {
    const all = A().state.summaries || [], me = all.find((x) => x.id === s.id) || null;
    const mine = all.filter((x) => x.sim === s.meta.sim && STA.library.sameCar(x.car, s.meta.car) && STA.library.sameTrack(x.track, s.trackName) && x.bestLap)
      .sort((a, b) => (a.recordedAt || 0) - (b.recordedAt || 0));
    const at = mine.findIndex((x) => x.id === s.id);
    return { me, n: at >= 0 ? at + 1 : null, typical: me && me.medianLap ? me.medianLap : null };
  }
  function openSection(key, id) {
    (ui().open || (ui().open = {}))[key] = true; render();
    const el = document.getElementById(id); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' });
  }

  function lapsFrom(s, an) {
    const n = an.lapNums.length, plain = n + (n === 1 ? ' lap' : ' laps');
    if (!STA.traffic || !s.meta.traffic || !s.meta.traffic.known) return plain;
    const busy = (an.laps || []).filter((i) => !STA.traffic.counts(s.laps[i])).length;
    return busy ? plain + ' (' + busy + ' in traffic)' : plain;
  }

  function weatherStrip(s) {
    const w = A().weatherOf(s.meta && s.meta.weather);
    if (!w.known || w.category === 'unknown') return null;
    const t = s.meta.weather.track, trk = t && typeof t === 'object' ? [t.start, t.end].filter((x) => typeof x === 'number' && isFinite(x)) : [];
    const temp = trk.length ? ', track ' + Math.round(trk.reduce((a, b) => a + b, 0) / trk.length) + ' °C' : '';
    return h('span', { class: 'where-weather', title: w.source || null, text: ' · ' + w.label.toLowerCase() + temp });
  }

  function planStrip(p) {
    if (!p) return null;
    const goal = p.goal.toFixed(1) + ' s', got = p.gained == null ? '' : p.gained.toFixed(2) + ' s of the ' + goal + ' goal';
    const text = p.n === 1 ? 'Three-run plan: run 1 of ' + p.of + ' this visit · goal ' + goal
      : p.n <= p.of ? 'Three-run plan: run ' + p.n + ' of ' + p.of + ' this visit · ' + got
      : 'After the three-run plan (run ' + p.n + ' of this visit) · ' + got;
    return h('span', { class: 'where-plan', text: ' · ' + text + (p.thin ? ' (run 1 had fewer than three laps near its best)' : '') });
  }
  const changeLine = (c) => (STA.advisor.ROLE[c.role] ? STA.advisor.labelFor(c.role, c.axle) : c.title) + ': ' + c.from + ' → ' + c.to;
  function planBlock(plan, p, pkg) {
    const parts = [];
    if (pkg) {
      const v = pkg.items[0].tracks.length;
      parts.push(h('h2', { text: 'Set before the next run: where this car was quickest on ' + v + ' earlier visits' }));
      parts.push(h('ul', { class: 'plain' }, pkg.items.map((it) => h('li', {}, [h('b', { text: changeLine(it) }),
        h('p', { class: 'hint', text: it.tracks.map((t) => t.track + ': ' + t.to).join('; ') })]))));
      parts.push(h('p', { class: 'hint', text: 'From your own quickest run on each of those visits, not from this run\'s telemetry. Brakes, wings, gearing and tyre pressures are left to this track.' }));
    } else if (p && p.n === 1 && plan.settled && plan.settled.tracks < plan.settled.need) {
      const t = plan.settled.tracks;
      parts.push(h('p', { class: 'hint', text: 'No carried-over package yet: this car has ' + t + (t === 1 ? ' earlier visit' : ' earlier visits') + ' of three or more runs in this weather, and it takes ' + plan.settled.need + '.' }));
    }
    if (p && p.quick) {
      const q = p.quick, me = p.runs[p.runs.length - 1], few = q.record.lapSpread == null ? ' (from fewer than three laps near its best)' : '';
      const head = 'Quickest so far this visit: run ' + q.run + ', ' + U.fmtLap(q.record.medianLap) + ' typical' + few + '. ';
      if (q.isThis) parts.push(h('p', { class: 'result win', text: 'Quickest so far this visit: this run, ' + U.fmtLap(q.record.medianLap) + ' typical' + few + '.' }));
      else if (q.lap && q.lap.fair != null) {
        const d = q.lap.fair * q.lap.before, fl = (q.lap.noise * q.lap.before).toFixed(2) + ' s', fuel = Math.abs(q.lap.fuelShift * q.lap.before) >= 0.01 ? ' once the fuel is allowed for' : '';
        const tail = d <= 0 ? 'level with it or quicker once the fuel is allowed for.'
          : d.toFixed(2) + ' s off' + fuel + (q.lap.word === 'slower' ? ', more than the ' + fl + ' scatter between two runs.' : ', inside the ' + fl + ' scatter between two runs: the stopwatch does not separate them.');
        parts.push(h('p', { class: 'result ' + (q.lap.word === 'slower' ? 'loss' : 'same'), text: head + 'This run: ' + U.fmtLap(me.medianLap) + ', ' + tail }));
      }
    }
    return parts.length ? h('section', { class: 'panel plan' }, parts) : null;
  }

  function renderAdvice() {
    const s = A().active();
    if (!s) return view().appendChild(empty('Setup advice', 'Load a telemetry file to get setup changes for the setup that was on the car.'));
    if (!s.refLap || !s.bestLap) return view().appendChild(empty('No timed lap', 'No timed lap in this file. Drive one complete lap that does not pass through the pits, then load it.'));
    const { an: measured, merged: an, notes, adv: advAll } = A().analysisFor(s), sim = s.meta.sim, car = s.meta.car;
    const plan = A().planFor(s) || {}, pst = plan.state, pkg = plan.settled && plan.settled.items.length ? plan.settled : null;
    const pkgKeys = new Set(pkg ? pkg.items.map((it) => it.role + '|' + (it.axle || '')) : []);
    const byPkg = advAll.suggestions.filter((x) => x.role && pkgKeys.has(x.role + '|' + (x.axle || '')));
    const sd = A().steadyFor(s, (x) => x.role && pkgKeys.has(x.role + '|' + (x.axle || ''))), rankOf = new Map(sd.first.concat(sd.pending, sd.later).map((x, i) => [x.key, i + 1]));
    const ranked = (list) => list.map((x) => Object.assign({}, x, { rank: rankOf.get(x.key) })), first = ranked(sd.first), later = ranked(sd.later), pending = ranked(sd.pending);
    const adv = Object.assign({}, advAll, { suggestions: first.concat(pending, later) });
    const byDefault = new Set(first.filter((x) => x.primary && !x.sideEffect && !x.conflict).slice(0, 2).concat(adv.suggestions.filter((x) => x.yours && x.ideaVerdict === 'good')).map((x) => x.key));
    const checked = sd.checking ? {} : ui().adviceChecked && ui().adviceFor === s.id ? ui().adviceChecked : (ui().adviceFor = s.id, ui().adviceChecked = Object.fromEntries(Array.from(byDefault, (k) => [k, true])));
    const again = () => { ui().contestOpen = null; ui().adviceChecked = null; render(); };
    const st = A().stintFor(s), goal = an.goal || 'qualifying', run = runOf(s);
    const typical = run.typical || s.bestLap.time;
    const rv = STA.learning.review(A().state.summaries, A().state.setups, s, STA.library.reasons.all(), STA.library.feel.all());

    const goalBar = h('div', { class: 'goal-bar', role: 'radiogroup', 'aria-label': 'What the setup is for' }, [h('span', { text: 'Setting up for ' }),
      ...[['race', 'A race run'], ['qualifying', 'Qualifying']].map(([g, t]) => h('button', { type: 'button', class: 'seg' + (goal === g ? ' on' : ''), role: 'radio', 'aria-checked': goal === g ? 'true' : 'false',
        disabled: g === 'race' && !st.enough ? true : null, title: g === 'race' && !st.enough ? st.why : null, text: t, onclick: () => { if (goal !== g) { A().setGoal(s, g); ui().adviceChecked = null; render(); } } }))]);
    const bestBusy = STA.traffic ? STA.traffic.text(s.bestLap) : '';
    const where = h('p', { class: 'where' }, [run.n ? h('b', { text: 'Run ' + run.n }) : null, (run.n ? ' at ' : '') + s.trackName + ' · best ', h('b', { class: 'num', text: U.fmtLap(s.bestLap.time) }),
      bestBusy ? h('span', { title: STA.traffic.detail(s.bestLap), text: ' (' + bestBusy + ')' }) : null,
      run.typical ? ' · typical ' : '', run.typical ? h('span', { class: 'num', text: U.fmtLap(run.typical) }) : null,
      run.typical && run.me.lapBasis === 'clear' && run.me.lapsLeft > 0 ? h('span', { title: 'Laps driven in a tow or following another car are left out of the typical lap, so it shows the car and not the traffic.', text: ' without ' + run.me.lapsLeft + (run.me.lapsLeft === 1 ? ' lap' : ' laps') + ' in traffic' }) : null,
      ' · from ' + lapsFrom(s, an),
      weatherStrip(s), planStrip(pst)]);
    let lastChange = null;
    const wxNow = s.meta && s.meta.weather, wxBefore = rv && !rv.first && rv.before ? rv.before.weather : null;
    if (rv && !rv.first && rv.before && !A().weatherComparable(wxBefore, wxNow)) {
      lastChange = h('div', { class: 'last-change' }, [h('p', { class: 'result same', text: 'The run before was ' + A().weatherOf(wxBefore).label.toLowerCase() + '; lap times are not compared across weather.' })]);
    } else if (rv && !rv.first && !rv.sameSetup && rv.lap && rv.lap.rel != null) {
      const lap = rv.lap, d = lap.after - lap.before, word = lap.word;
      const text = word === 'faster' ? (d < 0 ? 'Quicker than the run before: typical lap ' + Math.abs(d).toFixed(2) + ' s down.' : 'Quicker than the run before once the fuel is allowed for (typical lap ' + U.fmtLap(lap.after) + ' against ' + U.fmtLap(lap.before) + ').')
        : word === 'slower' ? (d > 0 ? 'Slower than the run before by ' + d.toFixed(2) + ' s a lap.' : 'Slower than the run before once the fuel is allowed for (typical lap ' + U.fmtLap(lap.after) + ' against ' + U.fmtLap(lap.before) + ').')
        : 'Same pace as the run before (' + U.fmtLap(lap.after) + ' against ' + U.fmtLap(lap.before) + ', inside your lap-to-lap scatter).';
      const changed = rv.changes.map((c) => (STA.advisor.ROLE[c.role] ? lower(STA.advisor.labelFor(c.role, c.axle)) : lower(c.title)) + ' ' + c.from + ' → ' + c.to);
      lastChange = h('div', { class: 'last-change' }, [
        h('p', { class: 'result ' + (word === 'faster' ? 'win' : word === 'slower' ? 'loss' : 'same'), text: text }),
        lap.trafficNote ? h('p', { class: 'changed', text: lap.trafficNote }) : null,
        h('p', { class: 'changed' }, [changed.length ? 'You changed: ' + capped(changed, 3, '; ') + '. ' : '',
          h('button', { class: 'link', type: 'button', text: 'Details', 'aria-label': 'Details: did the last change work?', onclick: () => openSection('review', 'sec-review') })]),
      ]);
    }
    view().appendChild(h('section', { class: 'panel state' }, [goalBar, where, lastChange]));
    const planEl = planBlock(plan, pst, pkg);
    if (planEl) view().appendChild(planEl);

    const newValue = (x) => {
      if (!s.setup) return null;
      try {
        const prop = STA.advisor.proposeSetup(s.setup, [x]), ps = prop.params.filter((p) => x.paramIds.indexOf(p.id) >= 0);
        const was = new Map(s.setup.params.map((p) => [p.id, p.num]));
        if (x.change && x.change.position) return ps[0].raw;
        if (!ps.length || ps.some((p) => p.was == null || !U.isNum(p.num) || !U.isNum(was.get(p.id)) || p.num === was.get(p.id))) return null;
        return Array.from(new Set(ps.map((p) => p.raw))).join(' / ');
      } catch (e) { return null; }
    };
    const card = (x, expanded) => {
      const tags = [];
      let caveat = null;
      const lapTag = x.lapAgainst ? ['warn', x.lapInside ? 'Your own direction: ' + x.lapAgainst : 'Against your lap record: ' + x.lapAgainst + '.'] : null;
      const insteadTag = x.alternativeTo ? ['warn', 'Instead of: ' + x.alternativeTo.join('; ')] : x.insteadOf ? ['warn', 'Instead of: ' + x.insteadOf] : null;
      if (insteadTag) tags.push(insteadTag);
      if (x.yours) tags.push(x.ideaVerdict === 'try' ? ['warn', 'Your idea: worth one run'] : ['good', 'Your idea']);
      if (x.learned) tags.push(['good', 'Learned on this car']);
      if (x.lapProven) tags.push(['good', x.lapProven]);
      if (lapTag) tags.push(lapTag);
      if (x.doubt) tags.push(['warn', 'Only if it is hard to drive: your quicker laps have more of this']);
      if (x.rearFirst) tags.push(['warn', 'After the rear is settled: the rear slides on this car']);
      const undoTag = x.undo ? ['warn', 'Takes back an earlier change'] : null;
      if (undoTag) tags.push(undoTag);
      const sideTag = x.sideEffect ? ['warn', 'Side effect: ' + x.sideEffect] : null;
      if (sideTag) tags.push(sideTag);
      if (x.when === 'start' || x.when === 'end') tags.push(['warn', whenTag(x.when, st)]);
      if (x.historyText) tags.push([x.record < 0 ? 'bad' : 'good', x.historyText]);
      if (x.byPast) tags.push(['', 'Close call: placed by your own runs']);
      const conflictTag = x.conflict ? ['warn', 'Works against: ' + x.conflict.join('; ')] : null;
      if (conflictTag) tags.push(conflictTag);
      for (const note of linkNotes(s.setup, x)) tags.push(['warn', note]);
      caveat = sideTag || lapTag || undoTag || conflictTag || insteadTag;
      const rest = tags.filter((t) => t !== caveat);
      const tagEls = (list) => h('p', { class: 'tags' }, list.map(([cls, text]) => h('span', { class: 'tag ' + cls, text })));

      const to = newValue(x), label = x.role && STA.advisor.ROLE[x.role] ? STA.advisor.labelFor(x.role, x.axle) : x.title;
      const action = to ? h('h3', {}, [label + ': ', h('span', { class: 'from', text: x.current }), ' → ', h('b', { text: to })])
        : h('h3', {}, [x.title, x.amount ? h('span', { class: 'amount', text: ' · ' + x.amount }) : null, h('span', { class: 'amount', text: (x.amount ? ', now ' : ' · now ') + x.current })]);
      const found = x.reasons.map(lower);
      const reason = x.fix ? x.effect : x.targetKey === 'pace' ? 'For: ' + found.join('; ') + '.' : 'Fixes ' + capped(found, 2, '; ') + '.';
      const openMenu = ui().contestOpen === x.blockKey;
      const contest = x.fix ? null : h('div', { class: 'contest-row' }, [
        h('button', { class: 'link', type: 'button', text: 'Contest this change', 'aria-expanded': openMenu ? 'true' : 'false',
          title: 'Take this change out and get the next way to the same effect',
          onclick: () => { ui().contestOpen = openMenu ? null : x.blockKey; render(); } }),
        openMenu ? h('div', { class: 'contest', role: 'group', 'aria-label': 'Why are you contesting this change?' },
          Object.keys(STA.advisor.CONTEST).map((why) => h('button', { class: 'btn ghost small', type: 'button', text: STA.advisor.CONTEST[why].label, onclick: () => { STA.library.contested.add(sim, car, x.blockKey, why); again(); } }))
            .concat([h('button', { class: 'btn ghost small', type: 'button', text: 'Not possible on this car', title: 'Records that this setting cannot go further than its current value on this car',
              onclick: () => {
                for (const p of s.setup.params) {
                  if (x.paramIds.indexOf(p.id) < 0) continue;
                  STA.library.limits.add(sim, car, Object.assign({ paramId: p.id, dir: p.flip ? (x.dir === '+' ? '-' : '+') : x.dir, num: U.isNum(p.num) ? p.num : null, raw: p.raw, label: p.section + ' / ' + p.label }, linkedAt(s.setup, p, x.dir)));
                }
                again();
              } })])) : null]);
      const lineText = lineNote(x);
      return h('article', { class: 'suggestion' }, [
        h('label', { class: 'check big' }, [h('input', { type: 'checkbox', checked: !!checked[x.key], 'aria-label': 'Include: ' + x.title, onchange: (ev) => { checked[x.key] = ev.target.checked; } }), h('span', { class: 'rank num', text: String(x.rank) })]),
        h('div', { class: 'suggestion-body' }, [
          action,
          h('p', { class: 'reason', text: reason }),
          x.how ? h('p', { class: 'line-note', text: x.how }) : null,
          lineText ? h('p', { class: 'line-note', text: lineText }) : null,
          caveat ? tagEls([caveat]) : null,
          more((expanded ? 'open-card-' : 'card-') + x.key, 'More', [
            h('p', { class: 'why' }, ['Now ', h('b', { text: x.current }), ' · ' + x.title + (x.amount ? ' · ' + x.amount : '') + (x.fix ? ' · ' + x.effect : (x.targetKey === 'pace' ? ' · For: ' : ' · Fixes: ') + found.join('; ') + (x.cost ? ' · Cost: ' + lower(x.cost) : ''))]),
            x.fix ? null : h('p', {}, [h('b', { text: 'How it works: ' }), x.effect]),
            rest.length ? tagEls(rest) : null,
            contest,
          ], { open: expanded, label: 'More on: ' + x.title, cls: 'card-more' }),
        ]),
        h('div', { class: 'suggestion-side' }, [confTag(x.confidence)]),
      ]);
    };
    const ln = A().lineFor(s), habitsNow = ln && ln.habits ? ln.habits.items : [];
    const LINE_SAY = { speed: 'carry less speed through the middle than your quickest passes at', radius: 'run a tighter arc than your quickest passes at',
      position: 'sit on a different line from your quickest passes at', turnin: 'turn in at a different point from your quickest passes at' };
    const andList = (a) => (a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0]);
    let lineSaid = false;
    function lineNote(x) {
      if (!habitsNow.length || lineSaid) return '';
      const bands = new Set(an.findings.filter((f) => (x.findingIds || []).indexOf(f.id) >= 0 && ['low', 'medium', 'high'].indexOf(f.band) >= 0).map((f) => f.band));
      if (!bands.size) return '';
      const by = new Map();
      for (const hb of habitsNow) if (bands.has(hb.band)) (by.get(hb.kind) || by.set(hb.kind, []).get(hb.kind)).push(hb.name);
      if (!by.size) return '';
      lineSaid = true;
      return 'Line: you also ' + Array.from(by, ([k, names]) => LINE_SAY[k] + ' ' + andList(names)).slice(0, 2).join('; and ') + '.';
    }
    const nameIn = h('input', { type: 'text', class: 'text', value: (s.setup ? s.setup.name : 'Setup') + ' – revised', 'aria-label': 'Name for the revised setup' });
    const doNext = [h('h2', { text: 'Do next' })];
    if (!s.setup) doNext.push(h('p', { class: 'empty', text: 'This file has no setup, so no change can be offered. The findings are under "What the telemetry shows" below.' }));
    else if (sd.checking) doNext.push(h('p', { class: 'finish', role: 'status' }, ['Checking which changes hold up with any one lap left out: ', h('span', { id: 'steady-count', class: 'num', text: sd.done + ' of ' + sd.of }), ' laps.']));
    else if (!adv.suggestions.length) doNext.push(h('p', { class: 'empty', text: an.findings.length ? 'No setup change is left for these findings on this car. ' + (adv.driving && adv.driving.length ? 'Change the driving instead (below), or allow' : 'Work on the driving (Driving technique tab), or allow') + ' a change again under "Not offered, and why".' : 'Nothing to fix in these laps. Keep this setup.' }));
    const moreLaps = 'Drive ' + (sd.enough ? 'a few more' : 'at least ' + sd.want) + ' clean laps on this same setup (' + minutesFor(sd.want, typical) + '), then load the run.';
    if (!first.length && pending.length) doNext.push(h('p', { class: 'finish need-laps' }, [h('b', { text: sd.laps < 2 ? 'One lap is not enough to choose a change. ' : 'No change holds up on these laps yet: leave out one lap and the pick changes. ' }), moreLaps]));
    if (first.length) doNext.push(h('div', { class: 'suggestions' }, first.map((x) => card(x, false))));
    if (first.length && sd.firm.size && !sd.enough) doNext.push(h('p', { class: 'hint few-laps', text: 'These hold up with any one lap left out, but they rest on ' + sd.laps + ' laps. ' + sd.want + ' or more clean laps make them surer.' }));
    if (pending.length) doNext.push(more('unsure-changes', 'Needs more laps (' + pending.length + ')', [
      h('p', { class: 'hint', text: sd.laps < 2 ? 'There is only one lap to go on, so these cannot be checked.' : (pending.length === 1 ? 'This one drops' : 'These drop') + ' out of the first three when one of your ' + sd.laps + ' laps is left out, so a single lap decides.' + (first.length ? ' ' + moreLaps : '') }),
      h('div', { class: 'suggestions' }, pending.map((x) => card(x, true)))]));
    if (later.length) doNext.push(more('more-changes', 'More changes (' + later.length + ')', [h('div', { class: 'suggestions' }, later.map((x) => card(x, true)))]));
    if (s.setup && adv.suggestions.length) {
      if (first.length) doNext.push(h('p', { class: 'finish', text: 'Then: save the ticked changes, drive ' + sd.want + ' or more clean laps (' + minutesFor(sd.want, typical) + '), and load the run.' }));
      doNext.push(h('div', { class: 'actions' }, [nameIn, h('button', { class: 'btn', type: 'button', text: 'Save ticked changes as a new setup', onclick: async () => {
        const picked = adv.suggestions.filter((x) => checked[x.key]);
        if (!picked.length) return A().say('warn', 'No change is ticked. Tick at least one, then save.');
        const prop = STA.advisor.proposeSetup(s.setup, picked, nameIn.value.trim() || undefined);
        prop.car = s.setup.car; prop.track = s.setup.track; prop.carClass = s.setup.carClass;
        await STA.library.saveSetup(prop, { userNamed: true });
        await A().refreshLibrary();
        ui().diffIds = [s.setup.id, prop.id]; A().state.tab = 'setups';
        A().say('ok', 'Saved "' + prop.name + '". It is shown next to the setup you drove.');
        A().renderAll();
      } })]));
    }

    const driveRows = (adv.driving || []).map((d) => ({ gain: null, li: () => h('li', {}, [h('b', { text: d.tips[0] + ' ' }), h('span', { class: 'evidence', text: 'For ' + lower(d.finding) + '.' })]) }))
      .concat(habitsNow.map((x) => ({ gain: x.gain, li: () => h('li', {}, [h('b', { text: x.action + ' ' }), h('span', { class: 'evidence', text: x.detail })]) })))
      .map((r, i) => ({ r, i })).sort((a, b) => ((b.r.gain || 0) - (a.r.gain || 0)) || a.i - b.i).map((o) => o.r);
    if (driveRows.length) {
      const nWhy = (adv.driving || []).length + habitsNow.length;
      doNext.push(h('div', { class: 'drive-first' }, [h('h3', { text: 'Or change the driving' }),
        h('ul', { class: 'plain' }, driveRows.slice(0, 2).map((r) => r.li())),
        more('drive-why', 'Why, and every tip (' + nWhy + ')', [h('ul', { class: 'plain' }, (adv.driving || []).map((d) => h('li', {}, [h('b', { text: d.finding + '. ' }), d.text + ' ', h('span', { class: 'evidence', text: 'Try: ' + d.tips.join(' ') })]))
          .concat(habitsNow.map((x) => h('li', {}, [h('b', { text: x.action + ' ' }), x.detail + ' ', h('span', { class: 'evidence', text: 'Against your three quickest passes there across the runs loaded.' })]))))]),
        h('button', { class: 'link', type: 'button', text: 'All driving advice', onclick: () => { A().state.tab = 'technique'; A().renderAll(); } })]));
    }
    view().appendChild(h('section', { class: 'panel' }, doNext));

    view().appendChild(h('section', { class: 'panel tell' }, [more('feel', [h('span', { text: 'Felt something different, or want to try a change of your own? ' }), h('span', { class: 'btn ghost small', text: 'Tell the app' })],
      feelPanel(s, an, notes, adv), { open: notes.felt.length > 0 || notes.ideas.length > 0, label: 'Tell the app what you felt, or a change you want to try', cls: 'tell-more' })]));

    const rest = [];
    const blockedList = STA.library.blocked.list(sim, car), contested = contestedList(sim, car, again);
    const heldBy = new Map();
    for (const k of adv.held || []) for (const i of k.items) { const e = heldBy.get(i.why) || heldBy.set(i.why, { titles: new Set(), findings: new Set() }).get(i.why); e.titles.add(i.title); e.findings.add(lower(k.finding)); }
    const nHeld = Array.from(heldBy.values()).reduce((n, e) => n + e.titles.size, 0), nOut = adv.skipped.reduce((n, k) => n + k.items.length, 0);
    const nAll = nHeld + (adv.exhausted || []).length + nOut + STA.library.contested.list(sim, car).length + blockedList.length + byPkg.length;
    const driveHint = adv.driving && adv.driving.length ? h('p', { class: 'hint', text: 'The changes for ' + adv.driving.map((d) => lower(d.finding)).join(' and ') + ' act mainly in that part of the corner. One that would add to a bigger problem elsewhere is left out.' }) : null;
    if (nAll || driveHint) rest.push(more('adv-out', 'Not offered, and why (' + nAll + ')', [
      driveHint,
      heldBy.size ? h('div', { class: 'skipped' }, [h('h3', { text: 'Left out on purpose' }),
        h('ul', { class: 'plain' }, Array.from(heldBy, ([why, e]) => h('li', {}, [h('b', { text: Array.from(e.titles).join(', ') + ': ' }), why + '. ', h('span', { class: 'evidence', text: 'The usual answer to ' + Array.from(e.findings).join('; ') + '.' })]))),
        h('p', { class: 'hint', text: 'To try one anyway, add it with "Tell the app" above. It is weighed against what it costs.' })]) : null,
      adv.exhausted && adv.exhausted.length ? h('div', { class: 'skipped' }, [h('h3', { text: 'No setup route left: drive around it' }),
        h('ul', { class: 'plain' }, adv.exhausted.map((e) => h('li', {}, [h('b', { text: e.finding + ': ' }), (e.why ? e.why + ' ' : '') + (e.tips.length ? e.tips.slice(0, 2).join(' ')
          : e.held ? 'every change for this is left out above, for the reasons given there.' : 'allow one of the contested changes again.')]))),
        h('button', { class: 'link', type: 'button', text: 'Open driving technique', onclick: () => { A().state.tab = 'technique'; A().renderAll(); } })]) : null,
      nOut ? h('div', { class: 'skipped' }, [h('h3', { text: 'Not offered' }), h('ul', { class: 'plain' }, adv.skipped.map((k) => h('li', {}, [h('b', { text: k.finding + ': ' }), k.items.join('; ') + '.'])))]) : null,
      byPkg.length ? h('div', { class: 'skipped' }, [h('h3', { text: 'Set by the carried-over package' }),
        h('ul', { class: 'plain' }, byPkg.map((x) => h('li', {}, [h('b', { text: x.title + ': ' }), 'the carried-over package sets this setting from your quickest runs.'])))]) : null,
      contested,
      blockedList.length ? h('div', { class: 'skipped' }, [h('h3', { text: 'Marked not possible' }),
        h('ul', { class: 'plain' }, blockedList.map((key) => { const [role, axle, dir] = key.split('|'); return h('li', {}, [STA.advisor.titleFor(role, dir, axle || null) + ' ',
          h('button', { class: 'link', type: 'button', text: 'Allow again', onclick: () => { STA.library.blocked.remove(sim, car, key); again(); } })]); }))]) : null,
    ], { id: 'sec-out' }));

    const B = STA.handling;
    let balance = null;
    if (an.balance) {
      const word = (v) => (v >= 0.25 ? 'understeer ' : v <= -0.10 ? 'oversteer ' : '');
      const pct = (v) => { const r = Math.round(v * 100); return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r) + '%'; };
      const cell = (m) => (m.idx == null ? '–' : word(m.idx) + pct(m.idx));
      const cls = (m) => (m.idx == null ? '' : m.idx >= 0.25 ? 'us' : m.idx <= -0.10 ? 'os' : '');
      const M = an.balance.matrix;
      const rows = B.PHASES.map((ph) => ({ ph: B.PHASE_TEXT[ph], low: cell(M[ph].low), medium: cell(M[ph].medium), high: cell(M[ph].high), all: cell(M[ph].all),
        _cell: { low: cls(M[ph].low), medium: cls(M[ph].medium), high: cls(M[ph].high), all: cls(M[ph].all) } }));
      balance = h('div', {}, [h('h3', { class: 'sub', text: 'Balance by corner phase and speed' }),
        table([{ key: 'ph', label: 'Phase' }, { key: 'low', label: 'Slow (' + B.BAND_RANGE.low + ')' }, { key: 'medium', label: 'Medium (' + B.BAND_RANGE.medium + ')' }, { key: 'high', label: 'Fast (' + B.BAND_RANGE.high + ')' }, { key: 'all', label: 'All' }], rows, { cls: 'balance' }),
        h('p', { class: 'hint', text: 'Steering held at the limit against what the car needs. Above +25% is understeer, below −10% is oversteer.' }),
      ]);
    }
    const nF = an.findings.length;
    rest.push(more('adv-tele', (notes.felt.length ? 'What the telemetry shows, and what you felt' : 'What the telemetry shows') + ' (' + nF + (nF === 1 ? ' finding)' : ' findings)'), [
      nF ? h('div', { class: 'findings compact' }, an.findings.map((f) => h('article', { class: 'finding' }, [
        h('div', { class: 'finding-head' }, [h('h3', { text: f.title }), f.felt ? h('span', { class: 'tag-you', text: 'You felt' }) : f.agreed ? h('span', { class: 'tag-you', text: 'Measured and felt' }) : null, f.whenText ? h('span', { class: 'tag-when', text: f.whenText }) : null, confTag(f.confidence)]),
        h('p', {}, [f.detail + ' ', f.causeText ? f.causeText + ' ' : '', h('span', { class: 'evidence', text: f.evidence })]),
        f.costText && !f.felt && !f.agreed ? h('p', { class: 'tags' }, [h('span', { class: 'tag ' + (f.cost.verdict === 'costs' ? 'bad' : 'good'), text: f.costText })]) : null,
        f.kind === 'bottoming' && s.ch.x && STA.ground.has(s) ? h('button', { class: 'link', type: 'button', text: 'Show where on the map', onclick: () => { ui().mapMode = 'ground'; ui().mapView = '2d'; ui().groundEnd = f.axle; A().state.tab = 'map'; A().renderAll(); } }) : null,
      ]))) : h('p', { class: 'empty', text: 'Nothing stands out in these laps.' }),
      gearingBlock(measured.gearing),
      an.setAside && an.setAside.length ? h('div', { class: 'skipped' }, [h('h3', { text: 'Set aside: you felt otherwise' }),
        h('ul', { class: 'plain' }, an.setAside.map((f) => h('li', {}, [h('b', { text: f.title + ' (telemetry): ' }), 'you felt ' + lower(f.because.title) + '. Your feel is used.'])))]) : null,
      an.notes.length ? h('ul', { class: 'notes' }, an.notes.map((n) => h('li', { text: n }))) : null,
      balance,
    ], { id: 'sec-tele' }));

    const review = reviewPanel(s, rv), learnt = learnedPanel(s);
    if (review) rest.push(more('review', review.summary, review.children, { id: 'sec-review' }));
    if (learnt) rest.push(more('learned', learnt.summary, learnt.children));
    rest.push(more('run', 'Fuel and tyre wear', runPanel(s, st, adv)));
    if (s.setup) rest.push(limitsPanel(s, adv));
    const goalText = goal === 'race' && st.enough
      ? 'Based on ' + an.lapNums.length + ' clean laps from the whole run. A change that would add to a bigger problem at the ' + st.labels[0].toLowerCase() + ' or the ' + st.labels[1].toLowerCase() + ' is left out.'
      : 'Based on your fastest laps.' + (st.enough ? ' Problems that only show on a full tank are ranked down.' : '');
    rest.push(more('adv-how', 'How this was worked out', [h('p', { class: 'hint', text: goalText + ' ' + (an.lapNums.length === 1 ? 'Lap ' : 'Laps ') + an.lapNums.slice().sort((a, b) => a - b).join(', ') + ' · ' + car + ' at ' + s.trackName + '.' })]));
    view().appendChild(h('section', { class: 'panel sections' }, rest));
  }

  function whenTag(when, st) {
    const lone = st && st.labels && st.labels[0] === 'Full tank';
    return when === 'start' ? (lone ? 'For a full tank' : 'For the start of the run (full tank, fresher tyres)') : (lone ? 'For a light tank' : 'For late in the run (light tank, older tyres)');
  }

  function runPanel(s, st, adv) {
    const W = STA.WHEELS, items = [];
    if (st.fuelPerLap) items.push(h('li', { text: 'Fuel: ' + st.fuelPerLap.toFixed(2) + ' L a lap' + (st.setupFuel ? '. The ' + st.setupFuel.litres.toFixed(1) + ' L in the setup lasts about ' + Math.floor(st.setupFuel.laps) + ' laps.' : '.') }));
    if (st.wear) {
      const per = st.wear.per, fr = (per[0] + per[1]) / 2, rr = (per[2] + per[3]) / 2;
      const which = fr > 0 && rr > 0 ? (rr >= 1.2 * fr ? ' The rears wear ' + (rr / fr).toFixed(1) + ' times as fast as the fronts.' : fr >= 1.2 * rr ? ' The fronts wear ' + (fr / rr).toFixed(1) + ' times as fast as the rears.' : ' Front and rear wear about evenly.') : '';
      items.push(h('li', { text: 'Tyre wear per lap: ' + W.map((w, i) => w + ' ' + per[i].toFixed(2) + '%').join(', ') + '.' + which + ' ' + (st.wear.source === 'pit' ? 'From the readings iRacing took in the pits after lap ' + st.wear.afterLap + ' (' + st.wear.laps + ' laps).' : 'Over ' + st.wear.laps + ' clean laps.') }));
    } else items.push(h('li', { text: s.meta.sim === 'iracing' ? 'Tyre wear: iRacing only takes wear readings in the pits. Stop in your pit box after a run to get them.' : 'Tyre wear: not in this recording.' }));
    const lines = st.enough ? st.text : [];
    const oneEnd = adv.suggestions.filter((x) => x.when === 'start' || x.when === 'end');
    const inCar = oneEnd.filter((x) => x.role === 'brakeBias' || x.role === 'tc' || x.role === 'abs');
    const advice = [];
    if (st.enough) {
      const looser = st.shifts.filter((x) => x.d < 0).length + (st.slides || []).filter((x) => x.to > x.from).length, tighter = st.shifts.filter((x) => x.d > 0).length;
      if (looser && !tighter) advice.push('The car gets looser as the run goes on. For a race, set it up so the end of the run is safe and live with a little more push at the start; for qualifying, the light-tank laps are what you will have.');
      else if (tighter && !looser) advice.push('The car pushes more as the run goes on. For a race, set it up a little loose at the start; for qualifying, the light-tank laps are what you will have.');
      else if (tighter && looser) advice.push('The balance moves in different directions in different corners as the run goes on, so a race setup has to sit between the two ends.');
      if (inCar.length) advice.push(inCar.map((x) => x.title.toLowerCase()).join(' and ').replace(/^./, (c) => c.toUpperCase()) + ' only help one end of the run. If the car lets you change them from the cockpit, change them as the run goes on instead of in the garage.');
      if ((st.text || []).some((l) => l.kind === 'ride')) advice.push('Ride heights in the garage are set with the fuel in the setup. Set them for the heaviest fuel you will run, or the car will touch the ground in the first laps.');
    }
    return [
      h('ul', { class: 'plain' }, items),
      st.enough ? h('h3', { class: 'sub', text: st.labels[0] + ' against ' + st.labels[1].toLowerCase() }) : null,
      st.enough ? h('p', { class: 'hint', text: st.together ? 'In one run the fuel burns off while the tyres wear, so a recording cannot tell the two apart. What it shows is how the car differs between the two ends of the run.' : 'The tyres are about the same age in both groups, so what differs is the fuel load.' }) : h('p', { class: 'hint', text: st.why || '' }),
      lines.length ? h('ul', { class: 'plain' }, lines.map((l) => h('li', { text: l.text }))) : null,
      advice.length ? h('div', { class: 'drive-first' }, [h('h3', { text: 'What it means for the setup' }), h('ul', { class: 'plain' }, advice.map((t) => h('li', { text: t })))]) : null,
    ];
  }

  function feelPanel(s, an, notes, adv) {
    const F = STA.feel, AD = STA.advisor, u = ui(), f = u.feelForm || (u.feelForm = { kind: 'understeer', phase: 'entry', band: 'all', amount: 1, axle: 'front' });
    const again = () => { u.adviceChecked = null; render(); };
    const numberOf = (x) => { const y = adv.suggestions.find((z) => z.key === x.key); return y ? y.rank : 0; };
    const bal = F.BALANCE[f.kind], words = (x) => (x.amount === 2 ? 'a lot' : 'a little');
    const feltText = (x) => (x.kind === 'good' ? 'Felt good, no complaints' : (F.findingOf(x) || { title: x.kind }).title + (x.kind === 'balanced' ? '' : ', ' + words(x)));
    const opt = (list, now) => list.map(([v, t]) => h('option', { value: v, selected: String(v) === String(now), text: t }));
    const pick = (key, label, list, cls) => h('label', { class: cls || '' }, [label, h('select', { onchange: (ev) => { f[key] = ev.target.value; if (key === 'kind') render(); } }, opt(list, f[key]))]);
    const addFelt = () => {
      const x = { kind: f.kind };
      if (bal) { x.phase = f.phase; x.band = f.band; }
      if (f.kind === 'bottoming') x.axle = f.axle;
      if (f.kind !== 'balanced' && f.kind !== 'good') x.amount = +f.amount === 2 ? 2 : 1;
      STA.library.feel.addFelt(s.id, x); again();
    };
    const feltList = notes.felt.length ? h('ul', { class: 'plain felt' }, notes.felt.map((x, i) => h('li', {}, [feltText(x) + ' ',
      h('button', { class: 'link', type: 'button', text: 'Remove', 'aria-label': 'Remove: ' + feltText(x), onclick: () => { STA.library.feel.removeFelt(s.id, i); again(); } })])))
      : h('p', { class: 'empty', text: 'Nothing noted yet for this run.' });
    const feltForm = h('div', { class: 'form' }, [
      pick('kind', 'What', F.KINDS, 'wide'),
      bal ? pick('phase', 'Where', [['entry', 'Corner entry'], ['mid', 'Mid-corner'], ['exit', 'Corner exit']]) : null,
      bal ? pick('band', 'Corners', F.BANDS.map(([v, t]) => [v, t.replace(/^./, (c) => c.toUpperCase())])) : null,
      f.kind === 'bottoming' ? pick('axle', 'Where', [['front', 'Front'], ['rear', 'Rear']]) : null,
      f.kind !== 'balanced' && f.kind !== 'good' ? pick('amount', 'How much', [[1, 'A little'], [2, 'A lot']]) : null,
      h('button', { class: 'btn ghost', type: 'button', text: 'Add', onclick: addFelt }),
    ]);

    const settings = [];
    if (s.setup) for (const role of Object.keys(AD.ROLE)) for (const axle of AD.ROLE[role].fixedAxle ? [null] : ['front', 'rear', null]) {
      const ps = STA.setup.byRole(s.setup, role, axle || undefined);
      if (!ps.length || (axle === null && !AD.ROLE[role].fixedAxle && ps.some((p) => p.axle))) continue;
      settings.push({ id: role + '|' + (axle || ''), role, axle, label: AD.labelFor(role, axle) });
    }
    const g = u.ideaForm || (u.ideaForm = {});
    if (!settings.some((x) => x.id === g.setting)) g.setting = settings.length ? settings[0].id : '';
    const cur = settings.find((x) => x.id === g.setting);
    if (g.dir !== '+' && g.dir !== '-') g.dir = '-';
    const aims = notes.felt.filter((x) => x.kind !== 'good' && x.kind !== 'balanced').map((x) => [F.feltKey(x), 'For: ' + lower(F.findingOf(x).title)]).concat([['pace', 'For: lap time'], ['none', 'Just trying it']]);
    if (!aims.some(([v]) => v === g.for)) g.for = aims[0][0];
    const addIdea = () => { if (!cur) return; STA.library.feel.addIdea(s.id, { role: cur.role, axle: cur.axle, dir: g.dir, for: g.for }); again(); };
    const VERDICT = { good: ['good', 'Good idea'], try: ['warn', 'Worth one run'], against: ['bad', 'Held back'], impossible: ['bad', 'Not possible'] };
    const judged = adv.ideas || [];
    const ideaList = notes.ideas.length ? h('ul', { class: 'plain ideas' }, notes.ideas.map((x, i) => {
      const j = judged.find((k) => k.idea === x) || judged.find((k) => k.role === x.role && (k.axle || null) === (x.axle || null) && k.dir === x.dir);
      const t = AD.ROLE[x.role] ? AD.titleFor(x.role, x.dir, x.axle || null) : x.role, v = j ? VERDICT[j.verdict] : null;
      const aim = x.for === 'pace' ? 'lap time' : x.for === 'none' ? 'just trying it' : (() => { const it = notes.felt.find((y) => F.feltKey(y) === x.for); return it ? lower(F.findingOf(it).title) : 'a feeling no longer noted'; })();
      return h('li', {}, [
        h('div', {}, [h('b', { text: t }), h('span', { class: 'evidence', text: ' · for ' + aim + ' ' }), v ? h('span', { class: 'tags' }, [h('span', { class: 'tag ' + v[0], text: v[1] })]) : null]),
        j ? h('p', { class: 'why', text: j.reasons.join(' ') + (j.instead ? ' Instead: ' + lower(j.instead) + '.' : '') + (j.merged && numberOf(j.merged) ? ' Number ' + numberOf(j.merged) + ' above.' : '') + (j.alsoApp && numberOf(j.alsoApp) ? ' The app lists it too (number ' + numberOf(j.alsoApp) + '), marked as working against this.' : '') }) : h('p', { class: 'why', text: s.setup ? 'Not a setting the app can check on this car.' : 'No setup in this file, so it cannot be checked.' }),
        h('button', { class: 'link', type: 'button', text: 'Remove', 'aria-label': 'Remove idea: ' + t, onclick: () => { STA.library.feel.removeIdea(s.id, i); again(); } }),
      ]);
    })) : h('p', { class: 'empty', text: 'No ideas noted for this run.' });
    const ideaForm = settings.length ? h('div', { class: 'form' }, [
      h('label', { class: 'wide' }, ['Setting', h('select', { onchange: (ev) => { g.setting = ev.target.value; render(); } }, settings.map((x) => h('option', { value: x.id, selected: x.id === g.setting, text: x.label })))]),
      cur ? h('label', {}, ['Change', h('select', { onchange: (ev) => { g.dir = ev.target.value; } }, opt([['+', AD.titleFor(cur.role, '+', cur.axle)], ['-', AD.titleFor(cur.role, '-', cur.axle)]], g.dir))]) : null,
      h('label', {}, ['Why', h('select', { onchange: (ev) => { g.for = ev.target.value; } }, opt(aims, g.for))]),
      h('button', { class: 'btn ghost', type: 'button', text: 'Add', onclick: addIdea }),
    ]) : null;
    return [
      h('p', { class: 'hint', text: 'For this run (' + A().whenText(s.meta.recordedAt) + '). Where your feel and the telemetry disagree, your feel is used. Note it after every run: that is how the app learns which changes worked.' }),
      h('div', { class: 'feel-cols' }, [
        h('div', {}, [h('h3', { text: 'How the car felt' }), feltList, feltForm]),
        h('div', {}, [h('h3', { text: 'Changes you want to try' }), ideaList, s.setup ? ideaForm : h('p', { class: 'hint', text: 'This file has no setup, so ideas cannot be checked.' })]),
      ]),
    ];
  }

  function contestedList(sim, car, again) {
    const list = STA.library.contested.list(sim, car);
    if (!list.length) return null;
    return h('div', { class: 'skipped' }, [h('h3', { text: 'Contested (this car, every track)' }),
      h('ul', { class: 'plain' }, list.map((e) => { const [role, axle, dir] = e.contest.split('|'); return h('li', {}, [h('b', { text: STA.advisor.titleFor(role, dir, axle || null) + ': ' }), STA.advisor.contestText(e) + ' ',
        h('button', { class: 'link', type: 'button', text: 'Allow again', onclick: () => { STA.library.contested.remove(sim, car, e.contest); again(); } })]); }))]);
  }

  function reviewPanel(s, rv) {
    const st = A().state;
    if (!rv || rv.first) return null;
    const laps = (b, a) => 'Typical lap ' + U.fmtLap(b.medianLap || b.bestLap) + ' → ' + U.fmtLap(a.medianLap || a.bestLap);
    if (rv.otherWeather) { const wx = (w) => A().weatherOf(w).label.toLowerCase();
      return { summary: 'Did the last change work? The run before was in different weather', children: [h('p', { class: 'hint', text: 'The run before (' + A().whenText(rv.before.recordedAt) + ') was ' + wx(rv.before.weather) + '; this one is ' + wx(rv.after.weather) + '. Lap times and findings are not compared across weather. Drive the two setups in the same conditions to compare them.' })] }; }
    if (rv.sameSetup) return { summary: 'Did the last change work? Same setup as the run before', children: [h('p', { class: 'hint', text: 'Same setup as the run before (' + A().whenText(rv.before.recordedAt) + '). ' + laps(rv.before, rv.after) + '.' })] };
    const verdict = { helped: 'Helped', none: 'No clear difference', hurt: 'Worse' };
    const again = () => { A().forget(s); ui().adviceChecked = null; render(); };
    const rows = rv.changes.map((c) => {
      const forWhat = c.targets.filter((t) => t.kind !== 'pace').map((t) => lower(t.title)).join('; ');
      const why = c.yours ? 'Your idea: ' + (c.why === 'pace' ? 'lap time' : c.why === 'none' ? 'just trying it' : forWhat || 'no reason given')
        : c.why === 'driver' ? 'Your answer: ' + forWhat : c.why === 'pace' ? 'App\'s reading: ' + lower(c.purpose) : c.why === 'app' ? 'App\'s reading: ' + forWhat : c.why === 'none' ? 'Just trying it' : 'No reason on record';
      const got = [];
      if (c.time) got.push(h('b', { text: STA.pace.secs(c.time.net) }), ' where it acts' + (c.time.parts.some((p) => Math.abs(p.d) >= 0.01) ? ': ' + c.time.text : ''));
      if (c.top && Math.abs(A().speed(c.top.d)) >= 0.5) got.push((got.length ? '. ' : '') + 'Top speed ' + (c.top.d > 0 ? '+' : '−') + Math.abs(A().speed(c.top.d)).toFixed(0) + ' ' + A().speedUnit());
      const probs = c.targets.filter((t) => t.kind !== 'pace');
      if (probs.length) got.push((got.length ? '. ' : '') + probs.map((t) => lower(t.title) + (t.byFeel ? ': ' : ' ') + t.text).join('; '));
      return {
        change: h('span', {}, [c.title, h('span', { class: 'evidence', text: ' ' + c.from + ' → ' + c.to })]),
        why,
        got: got.length ? h('span', {}, got) : '–',
        verdict: h('span', { class: 'verdict ' + c.verdict, text: c.overshot && c.verdict === 'helped' ? 'Helped, too far' : verdict[c.verdict] }),
        think: c.rethink,
      };
    });
    const unknown = rv.changes.filter((c) => c.why === 'unknown').length;
    const drive = rv.changes.filter((c) => c.targets.length && c.verdict !== 'helped' && (c.cause === 'driver' || c.cause === 'noLever'));
    const lap = rv.lap, lapWord = lap.rel == null ? '' : lap.word === 'same' ? ' (no real change)' : ' (' + Math.abs(lap.rel * 100).toFixed(2) + '% ' + lap.word + ')';
    const titleOf = (key) => { const c = rv.changes.find((x) => x.key === key); return c ? lower(c.title) : key; };
    return { summary: 'Did the last change work? Full detail', children: [
      h('p', { class: 'hint', text: 'Against the run before (' + A().whenText(rv.before.recordedAt) + ', "' + rv.setupBefore.name + '"). ' + laps(rv.before, rv.after) + lapWord + '.' }),
      lap.trafficNote ? h('p', { class: 'hint', text: lap.trafficNote }) : null,
      rv.pace ? h('p', { class: 'moved' }, [h('b', { text: 'Where the best lap moved: ' }),
        U.fmtLap(rv.pace.lapBefore) + ' → ' + U.fmtLap(rv.pace.lapAfter) + ' (' + STA.pace.secs(rv.pace.lap) + '). ' +
        (STA.pace.ZONES.filter((z) => Math.abs(rv.pace.zones[z]) >= 0.01).sort((a, b) => Math.abs(rv.pace.zones[b]) - Math.abs(rv.pace.zones[a])).map((z) => STA.pace.ZONE_TEXT[z] + ' ' + STA.pace.secs(rv.pace.zones[z])).join(', ') || 'No zone moved by a hundredth') +
        '. Top speed ' + A().speed(rv.pace.top.before).toFixed(0) + ' → ' + A().speed(rv.pace.top.after).toFixed(0) + ' ' + A().speedUnit() + '.']) : null,
      unknown ? h('p', { class: 'hint', text: (unknown === 1 ? 'One change has' : unknown + ' changes have') + ' no reason on record, so ' + (unknown === 1 ? 'it is' : 'they are') + ' judged on lap time. Note your ideas with what they are for before a run, and the app judges them against that.' }) : null,
      rv.feltBefore && !rv.feltAfter ? h('p', { class: 'instead', text: 'You noted how the car felt in the run before. Note how it felt in this run too, and the changes aimed at what you felt are judged by that.' }) : null,
      rows.length ? table([{ key: 'change', label: 'Changed' }, { key: 'why', label: 'What it was for' }, { key: 'got', label: 'Lap time and effect' }, { key: 'verdict', label: 'Result' }, { key: 'think', label: 'What the app makes of it' }], rows, { cls: 'review' })
        : h('p', { class: 'empty', text: 'Only settings the app does not judge changed (fuel, gearing, cooling).' }),
      rv.bonus.length ? h('ul', { class: 'plain gains' }, rv.bonus.map((b) => h('li', {}, [h('b', { text: 'Unexpected gain: ' }), lower(b.title) + ' ' + b.text + ', with nothing aimed at it. Credited to ' + b.credit.map(titleOf).join('; ') + '. ' +
        (b.credit.length > 1 ? 'Shared between ' + b.credit.length + ' changes. ' : '') + (rv.counted ? 'Used only to choose between close calls.' : 'Not counted: too many changes at once.')]))) : null,
      drive.length ? h('div', { class: 'skipped' }, [
        h('h3', { text: 'Try from the seat' }),
        h('ul', { class: 'plain' }, drive.map((c) => h('li', {}, [h('b', { text: c.targets[0].title + ': ' }), STA.technique.forTargets(c.targets).slice(0, 2).join(' ')]))),
        h('button', { class: 'link', type: 'button', text: 'Open driving technique', onclick: () => { st.tab = 'technique'; A().renderAll(); } }),
      ]) : null,
      h('p', { class: 'hint', text: (rv.changes.length > 1 ? rv.changes.length + ' changes at once, so the result is shared between them. ' : '') + (rv.counted ? '' : 'A run counts toward later advice only when at most ' + STA.learning.FEW_CHANGES + ' settings changed. ') + (lap.noise > 0.006 ? 'Lap times in these runs vary a lot, which weakens this. ' : '') + 'One comparison is weak evidence.' }),
    ] };
  }

  function learnedPanel(s) {
    const know = A().analysisFor(s).know;
    if (!know || !know.relay.length) return null;
    return { summary: 'What your runs have taught the app about this car (' + know.relay.length + ')', children: [
      h('ul', { class: 'plain learned' }, know.relay.map((r) => h('li', { class: r.kind }, [r.text + (r.top && Math.abs(A().speed(r.top.d)) >= 0.5 ? ' Top speed ' + (r.top.d > 0 ? '+' : '−') + Math.abs(A().speed(r.top.d)).toFixed(0) + ' ' + A().speedUnit() + '.' : '') + ' ', confTag(r.confidence)]))),
    ] };
  }

  const deg = (n, unit) => +(+n).toFixed(2) + (unit ? ' ' + unit : '');
  function linkedAt(setup, p, dir) {
    const k = STA.carLimits.linkOf(setup, p, dir) || (p.link && p.link.dir === dir ? { other: setup.params.find((q) => q.id === p.link.otherId) } : null);
    return k && k.other ? { when: { paramId: k.other.id, num: k.other.num, raw: k.other.raw } } : {};
  }
  function linkText(p) {
    const k = p.link, unit = p.unit, word = k.dir === '+' ? 'maximum' : 'minimum';
    const known = k.points.map((pt) => deg(pt.y, unit) + ' at ' + deg(pt.x, k.otherUnit)).join(', ');
    return 'the ' + word + ' depends on the ' + k.otherName + '. Recorded: ' + known + '. '
      + (k.known ? 'At ' + deg(k.at, k.otherUnit) + ' now: ' + deg(k.dir === '+' ? p.hi : p.lo, unit) + (k.estimated ? ' (estimate)' : '') + '.'
        : 'Not known at ' + deg(k.at, k.otherUnit) + ': when the garage stops you, use "Not possible on this car" and it is kept for that ' + k.otherName + ' angle.');
  }
  function linkNotes(setup, x) {
    const out = [];
    for (const p of setup.params) {
      if (!p.link) continue;
      const k = p.link, word = k.dir === '+' ? 'Max ' : 'Min ';
      if (x.paramIds.indexOf(p.id) >= 0 && x.dir === k.dir) out.push(k.known ? word + deg(k.dir === '+' ? p.hi : p.lo, p.unit) + ' at ' + deg(k.at, k.otherUnit) + ' ' + k.otherName + (k.estimated ? ' (estimate)' : '') : 'Limit depends on the ' + k.otherName + '; not known at ' + deg(k.at, k.otherUnit));
      else if (x.paramIds.indexOf(k.otherId) >= 0) out.push('The ' + STA.advisor.labelFor(p.role, p.axle).toLowerCase() + ' limit moves with the ' + k.otherName + ' on this car');
    }
    return Array.from(new Set(out));
  }

  function limitsPanel(s, adv) {
    const sim = s.meta.sim, car = s.meta.car, mine = STA.library.limits.list(sim, car), f = ui().limitForm || (ui().limitForm = { dir: '+', value: '' });
    const again = () => { ui().adviceChecked = null; render(); };
    const groups = new Map();
    for (const p of s.setup.params) {
      const unit = p.unit ? ' ' + p.unit : '', bits = [];
      if (p.link) { const label = p.role && STA.advisor.ROLE[p.role] ? STA.advisor.labelFor(p.role, p.axle) : p.label; groups.set('link|' + p.id, { label, text: linkText(p), src: 'reported by a driver; yours are added' }); continue; }
      if (p.lo != null && p.loSrc !== 'set by you') bits.push('min ' + +p.lo.toFixed(2) + unit);
      if (p.hi != null && p.hiSrc !== 'set by you') bits.push('max ' + +p.hi.toFixed(2) + unit);
      if (!bits.length) continue;
      const label = p.role && STA.advisor.ROLE[p.role] ? STA.advisor.labelFor(p.role, p.axle) : p.label;
      const src = String((p.loSrc !== 'set by you' && p.loSrc) || p.hiSrc).replace(/^from the /, ''), key = label + '|' + bits.join(', ') + '|' + src;
      if (!groups.has(key)) groups.set(key, { label, text: bits.join(', '), src });
    }
    const choices = s.setup.params.filter((p) => p.adjustable && !p.derived && U.isNum(p.num));
    if (!f.id || !choices.some((p) => p.id === f.id)) f.id = (choices.find((p) => p.role === 'rideHeight') || choices[0] || {}).id;
    const add = () => {
      const v = parseFloat(f.value), p0 = choices.find((p) => p.id === f.id);
      if (!p0 || !U.isNum(v)) return A().say('warn', 'Enter the limit as a number.');
      for (const p of choices) if (p === p0 || (p.role && p.role === p0.role && p.axle === p0.axle && p.label === p0.label && p.unit === p0.unit)) {
        STA.library.limits.add(sim, car, Object.assign({ paramId: p.id, dir: f.dir, num: v, raw: v + (p.unit ? ' ' + p.unit : ''), label: p.section + ' / ' + p.label }, linkedAt(s.setup, p, f.dir)));
      }
      f.value = ''; again();
    };
    const count = [groups.size ? groups.size + ' built in' : null, mine.length ? mine.length + ' yours' : null].filter(Boolean).join(', ') || 'none yet';
    return more('limits', 'Limits for the ' + car + ' (' + count + ')', [
      sim === 'lmu' ? h('p', { class: 'hint', text: 'LMU recordings carry every setting\'s range, so the advice already stops at them. Add only rules the sim does not enforce.' })
        : adv.car && !adv.car.url ? h('p', { class: 'hint', text: 'From the notes in iRacing\'s own setup files for the ' + adv.car.name + ' unless marked. A limit you add replaces the built-in one.' })
        : adv.car ? h('p', { class: 'hint' }, ['From ', h('a', { href: adv.car.url, target: '_blank', rel: 'noopener', text: 'iRacing\'s manual for the ' + adv.car.name }), ' unless marked. A limit you add replaces the built-in one.'])
        : h('p', { class: 'hint', text: 'None built in for this car. Add the ones you know.' }),
      groups.size ? h('ul', { class: 'plain' }, Array.from(groups.values()).map((g) => h('li', {}, [h('b', { text: g.label + ': ' }), g.text + ' (' + g.src + ')']))) : null,
      mine.length ? h('ul', { class: 'plain' }, mine.map((e) => h('li', {}, [h('b', { text: e.label + ': ' }), (e.dir === '-' ? 'min ' : 'max ') + e.raw + (e.when ? ' at ' + e.when.raw + ' ' + ((s.setup.params.find((q) => q.id === e.when.paramId) || {}).role === 'rearWing' ? 'rear wing' : 'of the linked setting') : '') + ' (yours) ',
        h('button', { class: 'link', type: 'button', text: 'Remove limit', onclick: () => { STA.library.limits.remove(sim, car, e.paramId, e.dir, e.when ? e.when.num : null); again(); } })]))) : null,
      choices.length ? h('div', { class: 'form' }, [
        h('label', { class: 'wide' }, ['Setting', h('select', { onchange: (ev) => { f.id = ev.target.value; } }, choices.map((p) => h('option', { value: p.id, selected: p.id === f.id, text: p.section + ' / ' + p.label + ' (now ' + p.raw + ')' })))]),
        h('label', {}, ['Rule', h('select', { onchange: (ev) => { f.dir = ev.target.value; } }, [h('option', { value: '+', selected: f.dir === '+', text: 'Cannot go above' }), h('option', { value: '-', selected: f.dir === '-', text: 'Cannot go below' })])]),
        h('label', {}, ['Value', h('input', { type: 'number', step: 'any', class: 'text', value: f.value, 'aria-label': 'Limit value', oninput: (ev) => { f.value = ev.target.value; }, onkeydown: (ev) => { if (ev.key === 'Enter') add(); } })]),
        h('button', { class: 'btn ghost', type: 'button', text: 'Add limit', onclick: add }),
      ]) : null,
    ]);
  }

  function renderTechnique() {
    const s = A().active();
    if (!s) return view().appendChild(empty('Driving technique', 'Load a telemetry file to see where your own driving has time in it.'));
    if (!s.refLap) return view().appendChild(empty('No complete lap', 'No complete lap in this file. Drive one full lap, then load it.'));
    const { an } = A().analysisFor(s), tech = A().techFor(s), run = runOf(s);
    const best = tech.ideal ? tech.ideal.time + tech.ideal.gain : s.bestLap ? s.bestLap.time : null;
    const typical = run.typical || best;
    const split = (t) => { const m = String(t || '').match(/^(.+?[.!?])\s+(.+)$/); return m ? [m[1], m[2]] : [String(t || ''), '']; };
    const item = (x, i, expanded) => {
      const [act, rest] = split(x.how);
      const worth = x.gain ? 'Worth up to ' + x.gain.toFixed(2) + ' s a lap. ' : x.title + '. ';
      return h('article', { class: 'finding' }, [
        h('div', { class: 'finding-head' }, [h('span', { class: 'rank num', text: String(i + 1) }), h('h3', { text: act }), confTag(x.confidence)]),
        h('p', { class: 'reason' }, [worth, h('span', { class: 'evidence', text: x.detail })]),
        more('tech-' + x.id, 'More', [
          x.gain ? h('p', { text: x.title + '.' }) : null,
          rest ? h('p', {}, [h('b', { text: 'Also: ' }), rest]) : null,
          h('p', {}, [h('b', { text: 'How it is measured: ' }), h('span', { class: 'evidence', text: x.evidence })]),
        ], { open: expanded, label: 'More on: ' + x.title, cls: 'card-more' }),
      ]);
    };
    const lapList = tech.laps.length ? (tech.laps.length === 1 ? 'Lap ' : 'Laps ') + capped(tech.laps.map(String), 5) + (tech.laps.length > 1 ? ' compared with each other' : '') : null;
    const ln = A().lineFor(s), items = tech.target ? tech.items : withLine(tech.items, ln), tg = A().targetsFor(s), T = tech.target;
    const first = items.slice(0, 3), later = items.slice(3);
    view().appendChild(h('section', { class: 'panel' }, [
      lapList || best ? h('p', { class: 'where' }, [lapList || '', best ? (lapList ? ' · ' : '') + 'best ' : '', best ? h('b', { class: 'num', text: U.fmtLap(best) }) : null,
        !T && tech.ideal && tech.ideal.gain > 0 ? ' · your best sections add up to ' : '', !T && tech.ideal && tech.ideal.gain > 0 ? h('span', { class: 'num', text: U.fmtLap(tech.ideal.time) }) : null]) : null,
      T ? h('p', { class: 'where' }, ['Quicker lap ', h('b', { class: 'num', text: U.fmtLap(T.time) }), ' · you are ', h('b', { class: 'num', text: T.gap.toFixed(2) + ' s' }), ' off: ' + T.corners.toFixed(2) + ' s in the corners, ' + T.straights.toFixed(2) + ' s on the straights']) : targetHint(s, tg),
      T && T.note ? h('p', { class: 'hint', text: T.note }) : null,
      h('h2', { text: 'On the next lap' }),
      first.length ? h('div', { class: 'findings compact' }, first.map((x, i) => item(x, i, false)))
        : h('p', { class: 'empty', text: !T && tech.laps.length < 2 ? 'One timed lap is not enough to compare. Drive 3 to 5 clean laps, then load the run.' : 'Nothing stands out: laps repeat and the pedal work is clean.' }),
      later.length ? more('tech-more', 'More to try (' + later.length + ')', [h('div', { class: 'findings compact' }, later.map((x, i) => item(x, i + 3, true)))]) : null,
      first.length && typical ? h('p', { class: 'finish', text: 'Then: drive 3 laps trying number 1 only, and load the run (' + minutesFor(3, typical) + ').' }) : null,
      tech.notes.length ? h('ul', { class: 'notes' }, tech.notes.map((n) => h('li', { text: n }))) : null,
    ]));
    const rest = [];
    if (T) rest.push(more('tech-corners', 'Corner by corner against the quicker lap', [cornerTable(s, T)]));
    if (tg.here.length || A().state.targets.length) rest.push(more('tech-targets', 'Quicker laps (' + A().state.targets.length + ')', targetList(s, tg)));
    const withTips = an.findings.map((f) => ({ f, tips: STA.technique.forFinding(f) })).filter((x) => x.tips.length);
    rest.push(more('tech-around', 'Driving around the car (' + withTips.length + ')', [
      h('p', { class: 'hint', text: 'For when a setup change did not work, the setting is at its limit, or the setup is fixed.' }),
      withTips.length ? h('div', { class: 'findings compact' }, withTips.map(({ f, tips }) => {
        const seen = tech.items.filter((x) => x.relates === f.kind + '|' + f.phase);
        return h('article', { class: 'finding' }, [
          h('div', { class: 'finding-head' }, [h('h3', { text: f.title })]),
          h('ul', { class: 'plain' }, tips.map((t) => h('li', { text: t })).concat(seen.map((x) => h('li', {}, [h('b', { text: 'Seen in your laps: ' }), lower(x.title) + '.'])))),
        ]);
      })) : h('p', { class: 'empty', text: 'No handling problem found, so nothing to drive around.' }),
    ]));
    const lineSec = linePanel(s, ln);
    if (lineSec) rest.push(more('tech-line', lineSec.summary, lineSec.children));
    if (an.tyreTemps) {
      const t = tyrePanel(s, an.tyreTemps);
      rest.push(more('tyres', t.summary, t.children, { open: t.outside }));
    }
    if (tech.items.length || tech.laps.length > 5) rest.push(more('measured', 'How these are measured', [
      tech.laps.length ? h('p', { class: 'hint', text: (tech.laps.length === 1 ? 'Lap ' : 'Laps ') + tech.laps.join(', ') + (tech.laps.length > 1 ? ', compared with each other.' : '.') }) : null,
      tech.items.length ? h('ul', { class: 'plain' }, tech.items.map((x) => h('li', {}, [h('b', { text: x.title + ': ' }), x.evidence]))) : null]));
    view().appendChild(h('section', { class: 'panel sections' }, rest));
  }

  const HOW_TO_EXPORT = 'On Garage 61, open the lap list for this car and track, open the menu beside Analyze and choose Export to CSV. Pick a lap on the fixed setup if there is one: then the car is the same as yours.';
  const pickTarget = () => h('button', { class: 'btn ghost', type: 'button', text: 'Add a quicker lap', onclick: () => document.getElementById('file-input').click() });

  function targetHint(s, tg) {
    if (s.meta.sim !== 'iracing' || !s.bestLap) return null;
    const car = tg.here.find((x) => x.state === 'car' && x.ref.time < s.bestLap.time), why = tg.here[0];
    if (car) return h('p', { class: 'where' }, ['You have a quicker lap here in another car: ' + (car.ref.car || 'car not named') + ', ' + U.fmtLap(car.ref.time) + '. ', h('button', { class: 'link', type: 'button', text: 'Compare with it anyway', onclick: () => A().allowTarget(car.ref, s) })]);
    const text = !why ? 'These compare you with yourself. Add a quicker driver\'s lap to see where the rest of the time is.'
      : why.state === 'slower' ? 'You are already quicker than the lap you added for this track. Add a quicker one.'
      : why.state === 'wet' ? 'This run was not dry, so the quicker lap is not used.'
      : why.state === 'far' ? 'The quicker lap is more than 8% faster, too far off to compare corner by corner. Add one closer to your pace.' : null;
    return text ? h('div', { class: 'target-hint' }, [h('p', { class: 'hint', text }), pickTarget(), h('p', { class: 'hint', text: HOW_TO_EXPORT })]) : null;
  }

  function targetList(s, tg) {
    const word = { use: 'used for this run', car: 'another car', slower: 'slower than you', wet: 'run not dry', far: 'too far off your pace' };
    const rows = A().state.targets.map((ref) => {
      const x = tg.here.find((q) => q.ref.id === ref.id), chosen = tg.use && tg.use.id === ref.id;
      return { car: ref.car || 'Not named', track: ref.track || 'Not named', time: U.fmtLap(ref.time), use: !x ? 'another track' : x.state === 'use' ? (chosen ? word.use : 'spare') : word[x.state],
        act: h('button', { class: 'link', type: 'button', text: 'Remove', 'aria-label': 'Remove the ' + U.fmtLap(ref.time) + ' lap', onclick: () => A().removeTarget(ref) }) };
    });
    return [h('p', { class: 'hint', text: HOW_TO_EXPORT + ' These laps stay in this browser and are left out of a library export.' }), pickTarget(),
      rows.length ? table([{ key: 'car', label: 'Car' }, { key: 'track', label: 'Track' }, { key: 'time', label: 'Lap', num: true }, { key: 'use', label: 'This run' }, { key: 'act', label: '' }], rows) : null];
  }

  function cornerTable(s, T) {
    const g = STA.session.lapGrid(s, s.bestLap), sp = (v) => A().speed(v).toFixed(0), unit = A().speedUnit(), both = (a, b) => (a == null && b == null ? '' : (a == null ? 'none' : a) + ' / ' + (b == null ? 'none' : b));
    const at = (i) => (i == null ? null : Math.round(g.d[i]));
    const rows = T.table.map((x) => ({ name: x.name, lost: U.fmtDelta(x.driver, 2), brake: both(at(x.mine.brakeAt), at(x.ref.brakeAt)), slow: sp(x.mine.min) + ' / ' + sp(x.ref.min),
      on: both(at(x.mine.on), at(x.ref.on)), gear: both(x.mine.gear, x.ref.gear), _cls: x.driver >= 0.08 ? '' : 'muted' }));
    return h('div', {}, [h('p', { class: 'hint', text: 'You / quicker lap. Distances are metres from the start line.' }),
      table([{ key: 'name', label: 'Corner' }, { key: 'lost', label: 'Lost, s', num: true }, { key: 'brake', label: 'Brake at, m', num: true }, { key: 'slow', label: 'Slowest, ' + unit, num: true }, { key: 'on', label: 'Full throttle at, m', num: true }, { key: 'gear', label: 'Gear', num: true }], rows)]);
  }

  function withLine(items, ln) {
    const hb = ln && ln.habits ? ln.habits.items : [];
    if (!hb.length) return items;
    const out = items.map((x) => Object.assign({}, x)), merged = new Set();
    const num = (t) => +String(t).replace(/^C/, '');
    for (const it of items) if (it.coach) for (const nm of it.corners) { const [a, b] = nm.split(',')[0].split('–').map(num); for (const x of hb) { const q = num(x.name); if (q >= a && q <= (b || a)) merged.add(x.name); } }
    for (const x of hb) {
      if (merged.has(x.name)) continue;
      out.push({ id: 'line-' + x.name, area: 'Line', gain: x.gain, corners: [x.name], confidence: x.of >= 10 ? 'medium' : 'low', title: 'Line through ' + x.name,
        detail: x.detail, how: x.action, evidence: 'Against your three quickest passes through ' + x.name + ' across the runs loaded, each judged against its own run.' });
    }
    return out.map((x, i) => ({ x, i })).sort((a, b) => ((b.x.gain || 0) - (a.x.gain || 0)) || a.i - b.i).map((o) => o.x);
  }

  function linePanel(s, ln) {
    if (!s.corners || !s.corners.length || !s.ch.x) return null;
    const ref = ln && ln.ref, n = s.corners.length, sp = (ms) => A().speed(ms), unit = A().speedUnit();
    const summary = 'Your line, corner by corner (' + n + (n === 1 ? ' corner)' : ' corners)');
    if (!ref || !ref.corners.length || !ref.corners.some((c) => c.passes >= STA.line.QUICK)) {
      return { summary, children: [h('p', { class: 'empty', text: 'Not enough passes yet: the line needs ' + STA.line.MIN_PASSES + ' passes per corner. Load more runs of this car at this track.' })] };
    }
    const pos = { offTurnIn: 'turn-in', offApex: 'the apex', offOut: 'the exit' };
    const md = (a) => { const b = a.filter((v) => typeof v === 'number' && isFinite(v)); return b.length ? U.median(b) : null; };
    const rows = ref.corners.map((c) => {
      const mine = c.all.filter((p) => p.sid === s.id), q = c.quick, bits = [];
      if (q && mine.length) {
        const v = md(mine.map((p) => p.minSpeed)), r = md(mine.map((p) => p.minRadius));
        if (v != null) bits.push('slowest ' + U.fmtDelta(sp(v - q.minSpeed), 0) + ' ' + unit);
        if (r != null && q.minRadius) bits.push('arc ' + U.fmtDelta(Math.round((r / q.minRadius - 1) * 100), 0) + '%');
        for (const k of Object.keys(pos)) { const o = md(mine.map((p) => p[k])); if (o != null && q[k] != null && Math.abs(o - q[k]) >= STA.line.POS_M) bits.push(Math.abs(o - q[k]).toFixed(1) + ' m nearer the ' + (o < q[k] ? 'outside' : 'inside') + ' at ' + pos[k]); }
      }
      return { name: c.name, passes: c.settled ? String(c.passes) : c.passes < STA.line.MIN_PASSES ? c.passes + ' of ' + STA.line.MIN_PASSES + ' passes' : c.passes + ', not settled',
        run: !c.settled ? '' : mine.length ? bits.join(', ') || 'same as your quickest passes' : 'not driven this run',
        _cls: c.settled ? '' : 'muted' };
    });
    return { summary, children: [
      h('p', { class: 'hint', text: 'Your quickest passes: the three quickest through each corner across the runs loaded, each judged against its own run, so a quicker setup or a lighter tank does not pick them. '
        + 'A difference under 1 m across the road is inside your own lap-to-lap scatter and is not shown. Speed at the slowest point and the width of the arc are the two that went with time on your recordings.' }),
      table([{ key: 'name', label: 'Corner' }, { key: 'passes', label: 'Passes', num: true }, { key: 'run', label: 'This run against your quickest passes' }], rows, { cls: 'line-table' }),
    ] };
  }

  function tyrePanel(s, info) {
    const T = STA.tyres, sim = s.meta.sim, car = s.meta.car, win = info.win, W = STA.WHEELS;
    const cap = (t) => String(t).replace(/^./, (c) => c.toUpperCase());
    const name = (w) => cap(T.WHEEL_TEXT[W[w]]);
    const again = () => { A().forget(s); render(); };
    const f = ui().tyreForm || (ui().tyreForm = {}), pub = T.published(sim, car, s.meta.carClass);
    const lo = h('input', { type: 'number', class: 'text num-in', min: 20, max: 200, step: 1, value: f.lo != null ? f.lo : win.lo, 'aria-label': 'Lowest working temperature, °C', oninput: (ev) => { f.lo = ev.target.value; } });
    const hi = h('input', { type: 'number', class: 'text num-in', min: 30, max: 240, step: 1, value: f.hi != null ? f.hi : win.hi, 'aria-label': 'Highest working temperature, °C', oninput: (ev) => { f.hi = ev.target.value; } });
    const msg = h('span', { class: 'hint' });
    const form = h('div', { class: 'row-form' }, [h('span', { text: 'Working window for the ' + car + ': ' }), lo, h('span', { text: ' to ' }), hi, h('span', { text: ' °C ' }),
      h('button', { class: 'btn', type: 'button', text: 'Save window', onclick: () => {
        if (STA.library.tyreWindow.set(sim, car, lo.value, hi.value)) { ui().tyreForm = {}; again(); } else msg.textContent = 'Enter a lower and a higher temperature, for example 80 and 100.';
      } }),
      win.mine ? h('button', { class: 'link', type: 'button', text: pub ? 'Use the published window (' + pub.lo + '–' + pub.hi + ' °C)' : 'Use the general guide (' + T.DEFAULT.lo + '–' + T.DEFAULT.hi + ' °C)', onclick: () => { STA.library.tyreWindow.clear(sim, car); ui().tyreForm = {}; again(); } }) : null, msg]);
    const winText = win.mine ? 'Your window for this car: ' + win.lo + '–' + win.hi + ' °C.'
      : win.pub ? 'Using ' + win.lo + '–' + win.hi + ' °C, ' + T.sourceText(win) + '. Set your own if the pit menu shows a different ideal temperature for your compound.'
      : 'Using a general guide of ' + win.lo + '–' + win.hi + ' °C. The right window depends on the car and compound' + (sim === 'lmu' ? '; Le Mans Ultimate shows the ideal temperature for each compound in the pit menu.' : '.');

    let status;
    if (info.mode === 'window') {
      status = info.shares ? table([{ key: 'w', label: 'Tyre' }, { key: 'avg', label: 'Average, °C', num: true }, { key: 'b', label: 'Under the window', num: true }, { key: 'i', label: 'In it', num: true }, { key: 'o', label: 'Over it', num: true }],
        info.shares.map((x, w) => ({ w: name(w), avg: U.fmt(x.avg, 0), b: U.fmt(x.below * 100, 0) + '%', i: U.fmt(x.inside * 100, 0) + '%', o: U.fmt(x.above * 100, 0) + '%' })))
        : h('p', { class: 'empty', text: 'No complete lap to measure.' });
    } else if (info.reading) {
      const word = { cold: 'Under the window', in: 'In the window', hot: 'Over the window' };
      status = h('div', {}, [h('p', { class: 'hint', text: 'Carcass readings iRacing took in the pits after lap ' + info.reading.afterLap + '. These are the temperatures the window refers to.' }),
        table([{ key: 'w', label: 'Tyre' }, { key: 'in', label: 'Inner, °C', num: true }, { key: 'mid', label: 'Middle, °C', num: true }, { key: 'out', label: 'Outer, °C', num: true }, { key: 'avg', label: 'Average, °C', num: true }, { key: 'v', label: 'Against the window' }],
          info.reading.rows.map((x, w) => ({ w: name(w), in: U.fmt(x.inner, 0), mid: U.fmt(x.mid, 0), out: U.fmt(x.outer, 0), avg: U.fmt(x.avg, 0), v: word[info.reading.verdict[w]] })))]);
    } else status = h('p', { class: 'empty', text: 'iRacing took no tyre readings in the pits after these laps, so the app cannot tell whether they reached the window. Stop in your pit box after a run: iRacing takes the readings there.' });

    const spots = info.spots.length ? h('div', { class: 'findings compact' }, info.spots.map((x) => h('article', { class: 'finding' }, [
      h('div', { class: 'finding-head' }, [h('h3', { text: x.corner + ', ' + T.WHEEL_TEXT[x.wheel] + ' tyre' })]),
      h('p', {}, [info.mode === 'window'
        ? 'Reaches ' + x.peak.toFixed(0) + ' °C, over the ' + win.hi + ' °C top of the window, mostly ' + (x.phase === 'braking' ? 'under braking' : x.phase === 'exit' ? 'on the way out' : 'in the middle of the corner') + '. '
        : 'Heats up ' + x.excess.toFixed(0) + ' °C over its lap average (to ' + x.peak.toFixed(0) + ' °C on the surface); in a typical corner it gains ' + Math.max(0, x.typical).toFixed(0) + ' °C. Mostly ' + (x.phase === 'braking' ? 'under braking' : x.phase === 'exit' ? 'on the way out' : 'in the middle of the corner') + '. ',
      h('span', { class: 'evidence', text: 'Seen on ' + x.laps + ' of ' + x.of + ' laps.' })]),
      h('p', {}, [h('b', { text: 'Try: ' }), x.tip]),
      s.ch.x || s.ch.lat ? h('button', { class: 'link', type: 'button', text: 'Show on the map', onclick: () => { ui().mapMode = 'tyres'; ui().mapView = '2d'; ui().tyreWheel = x.w; A().state.tab = 'map'; A().renderAll(); } }) : null,
    ]))) : h('p', { class: 'empty', text: info.mode === 'window'
      ? 'No tyre goes over the window in a corner. Le Mans Ultimate\'s tyre temperatures change slowly, so short spikes would not show.'
      : 'No corner stands out: each tyre heats up about as much in every corner.' });

    const long = info.runs.filter((r) => r.laps.length >= 2 && !(r.warmAt == null && r.short && info.mode !== 'window'));
    const runs = long.length ? long : info.runs.filter((r) => r.laps.length >= 2);
    const list = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
    const runText = (r) => {
      const first = r.laps[0], n = r.laps.length;
      const head = 'Run from lap ' + first.num + ' (' + n + ' laps): ';
      if (r.warmAt == null) {
        if (info.mode !== 'window' && r.short) return head + 'too few clean laps to tell when the tyres came in.';
        const w = r.lastWheel, end = r.laps[n - 1].temps[w];
        return head + (w >= 0 ? 'the ' + T.WHEEL_TEXT[W[w]] + ' never reached ' + (info.mode === 'window' ? 'the window' : 'its working temperature') + ' (' + end.toFixed(0) + ' °C on the last lap).' : 'the tyres never settled.')
          + (r.coldPushed.length ? ' Lap' + (r.coldPushed.length > 1 ? 's ' : ' ') + list(r.coldPushed.map((x) => x.num)) + (r.coldPushed.length > 1 ? ' were' : ' was') + ' within 3% of your best on those tyres.' : '');
      }
      const lap = r.laps[r.warmAt];
      return head + 'all four came in on lap ' + lap.num + ', the ' + ordinal(r.warmAt + 1) + ' lap of the run' + (r.lastWheel >= 0 ? ' (the ' + T.WHEEL_TEXT[W[r.lastWheel]] + ' was last)' : '') + '.'
        + (r.coldPushed.length ? ' Lap' + (r.coldPushed.length > 1 ? 's ' : ' ') + list(r.coldPushed.map((x) => x.num)) + (r.coldPushed.length > 1 ? ' were' : ' was') + ' within 3% of your best before then.' : '');
    };
    const runTable = (r) => table([{ key: 'l', label: 'Lap' }, { key: 't', label: 'Time', num: true }].concat(W.map((w) => ({ key: w, label: w + ', °C', num: true }))),
      r.laps.map((x, k) => Object.assign({ l: x.num + (k === r.warmAt ? ' (in)' : ''), t: x.time ? U.fmtLap ? U.fmtLap(x.time) : x.time.toFixed(3) : (x.pit ? 'pit lane' : 'part lap') }, ...W.map((w, i) => ({ [w]: U.fmt(x.temps[i], 0) })))));
    const warm = h('div', {}, [
      runs.length ? h('ul', { class: 'plain' }, runs.map((r) => h('li', { text: runText(r) }))) : h('p', { class: 'empty', text: 'No run long enough to see the tyres warm up.' }),
      runs.length ? h('h3', { class: 'sub', text: 'Tyre temperature lap by lap' }) : null,
      runs.length ? h('div', {}, runs.map((r) => h('div', {}, [h('p', { class: 'hint', text: 'Run from lap ' + r.laps[0].num + '. Average over the lap while driving' + (info.mode === 'window' ? '.' : '; "in" marks the lap all four reached the temperature they settle at on this run.') }), runTable(r)]))) : null,
    ]);
    const rt = info.routine;
    const routine = h('ol', { class: 'steps' }, rt.steps.map((x) => h('li', {}, [h('b', { text: x.title + '. ' }), x.text])));

    const outs = info.mode === 'window' ? (info.shares || []).map((x, w) => (x.avg < win.lo ? T.WHEEL_TEXT[W[w]] + ' under' : x.avg > win.hi ? T.WHEEL_TEXT[W[w]] + ' over' : null)).filter(Boolean)
      : info.reading ? info.reading.verdict.map((v, w) => (v === 'cold' ? T.WHEEL_TEXT[W[w]] + ' under' : v === 'hot' ? T.WHEEL_TEXT[W[w]] + ' over' : null)).filter(Boolean) : [];
    const summary = 'Tyre temperatures' + (outs.length ? ': ' + capped(outs, 2) + ' the window' : info.spots.length ? ': ' + T.WHEEL_TEXT[info.spots[0].wheel] + ' heats up most, in ' + info.spots[0].corner : '');
    return { summary, outside: outs.length > 0, children: [
      h('p', { class: 'hint', text: winText + (info.mode === 'window' ? '' : ' iRacing\'s surface temperatures on track read well under its pit readings, so on track each tyre is compared with its own lap.') }),
      form,
      h('h3', { class: 'sub', text: 'Against the window' }), status,
      h('h3', { class: 'sub', text: 'Where the tyres heat up most' }), spots,
      h('h3', { class: 'sub', text: 'Warming up' }), warm,
      h('h3', { class: 'sub', text: 'Warm-up routine' }), routine,
      h('p', { class: 'hint', text: 'The braking advice comes from a back-to-back test in iRacing (simracingcockpit.gg): hard braking into corners raised tyre temperature more than weaving, and stop-and-go did not help. How long a car takes to warm up is from your own runs where the recording shows it.' }),
    ] };
  }
  const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'));

  function renderBaseline() {
    const st = A().state, s = A().active(), b = ui().baseline || (ui().baseline = {});
    const all = st.setups;
    if (!all.length && !s) return view().appendChild(empty('Baseline setup', 'Load a telemetry file or a setup first. The app then checks whether you already have a setup in progress for that car and track before proposing a new starting point.'));
    if (!b.sim) { b.sim = s ? s.meta.sim : all[0].sim; b.car = s ? s.meta.car : all[0].car; b.track = s ? s.trackName : all[0].track; }
    const uniq = (arr) => Array.from(new Set(arr.filter(Boolean))).sort();
    const cars = uniq(all.filter((x) => x.sim === b.sim).map((x) => x.car).concat(st.sessions.filter((x) => x.meta.sim === b.sim).map((x) => x.meta.car)));
    const tracks = uniq(all.filter((x) => x.sim === b.sim).map((x) => x.track).concat(st.summaries.filter((x) => x.sim === b.sim).map((x) => x.track), st.sessions.filter((x) => x.meta.sim === b.sim).map((x) => x.trackName)));
    if (cars.length && cars.indexOf(b.car) < 0) b.car = cars[0];
    if (tracks.length && tracks.indexOf(b.track) < 0) b.track = tracks[0];
    const carClass = (all.find((x) => x.sim === b.sim && STA.library.sameCar(x.car, b.car)) || {}).carClass || (s && s.meta.car === b.car ? s.meta.carClass : '');
    const selEl = (val, opts, on) => h('select', { onchange: (ev) => { on(ev.target.value); b.result = null; b.forceNew = false; render(); } }, opts.map(([v, t]) => h('option', { value: v, selected: v === val, text: t })));

    view().appendChild(h('section', { class: 'panel' }, [
      h('h2', { text: 'Which car and track?' }),
      h('div', { class: 'form' }, [
        h('label', {}, ['Sim', selEl(b.sim, [['iracing', 'iRacing'], ['lmu', 'Le Mans Ultimate']], (v) => { b.sim = v; b.car = null; b.track = null; b.refId = null; })]),
        h('label', {}, ['Car', selEl(b.car, cars.map((c) => [c, c]), (v) => { b.car = v; b.refId = null; })]),
        h('label', {}, ['Track', selEl(b.track, tracks.map((c) => [c, c]), (v) => { b.track = v; })]),
      ]),
    ]));

    const q = { sim: b.sim, car: b.car, track: b.track, carClass };
    const prev = STA.baseline.findPrevious(all, q), rec = STA.baseline.recommend(prev);
    const setupLine = (x) => h('li', {}, [h('b', { text: x.name }), ' for ' + x.track + (x.usage && x.usage.lastUsed ? ', last used ' + A().dateText(x.usage.lastUsed) : '') + (x.usage && x.usage.bestLap ? ', best lap ' + U.fmtLap(x.usage.bestLap) : '') + (x.usage && x.usage.sessions.length ? ', ' + x.usage.sessions.length + (x.usage.sessions.length === 1 ? ' session' : ' sessions') : '')]);
    const prevPanel = h('section', { class: 'panel' + (rec.mode === 'continue' ? ' notice' : '') }, [
      h('h2', { text: 'Earlier work on this car' }),
      h('p', { class: 'lead', text: rec.text }),
      prev.sameCombo.length ? h('div', {}, [h('h3', { text: 'In progress at this track' }), h('ul', { class: 'plain' }, prev.sameCombo.slice(0, 5).map(setupLine))]) : null,
      prev.sameCar.length ? h('div', {}, [h('h3', { text: 'Same car at other tracks' }), h('ul', { class: 'plain' }, prev.sameCar.slice(0, 5).map(setupLine))]) : null,
      prev.sameClassTrack.length ? h('div', {}, [h('h3', { text: 'Other ' + carClass + ' cars at this track (check before reusing)' }), h('ul', { class: 'plain' }, prev.sameClassTrack.slice(0, 4).map(setupLine))]) : null,
      prev.simBaselines.length ? h('div', {}, [h('h3', { text: 'Sim baselines in the library' }), h('ul', { class: 'plain' }, prev.simBaselines.slice(0, 4).map(setupLine))]) : null,
      rec.mode === 'continue' ? h('div', { class: 'actions' }, [
        h('button', { class: 'btn', type: 'button', text: 'Continue with "' + rec.setup.name + '"', onclick: () => {
          ui().diffIds = [rec.setup.id].concat(prev.simBaselines[0] ? [prev.simBaselines[0].id] : prev.sameCombo[1] ? [prev.sameCombo[1].id] : []);
          st.tab = 'setups'; A().renderAll();
        } }),
        h('button', { class: 'btn ghost', type: 'button', text: 'Build a new baseline anyway', onclick: () => { b.forceNew = true; render(); } }),
      ]) : null,
    ]);
    view().appendChild(prevPanel);
    if (rec.mode === 'continue' && !b.forceNew) return;
    if (rec.mode === 'none') {
      view().appendChild(h('section', { class: 'panel' }, [h('h2', { text: 'Nothing to build from yet' }),
        h('p', { text: b.sim === 'iracing' ? 'iRacing setup files (.sto) cannot be read directly, but every telemetry file carries the setup that was on the car. Drive a lap on the iRacing baseline setup with telemetry recording on, then drop that .ibt file here.' : 'Drop the default .svm for this car (from UserData\\player\\Settings\\<track>), or a telemetry file recorded on it.' })]));
      return;
    }

    const pool = all.filter((x) => x.sim === b.sim && STA.library.sameCar(x.car, b.car)).sort((x, y) => ((y.usage && y.usage.lastUsed) || y.createdAt || 0) - ((x.usage && x.usage.lastUsed) || x.createdAt || 0));
    const ordered = prev.simBaselines.concat(pool.filter((x) => prev.simBaselines.indexOf(x) < 0));
    if (!b.refId || !ordered.some((x) => x.id === b.refId)) b.refId = (rec.mode === 'adapt' ? rec.setup : ordered[0]).id;
    const ref = ordered.find((x) => x.id === b.refId);
    const profSrc = st.sessions.find((x) => x.meta.sim === b.sim && STA.library.sameTrack(x.trackName, b.track) && x.profile) || st.summaries.filter((x) => x.sim === b.sim && STA.library.sameTrack(x.track, b.track) && x.profile).sort((x, y) => y.recordedAt - x.recordedAt)[0];
    const profile = profSrc ? profSrc.profile : null;
    b.pref = b.pref || { downforce: 'auto', surface: 'auto', corners: 'auto', balance: 'neutral' };
    const prefSel = (key, opts) => h('select', { onchange: (ev) => { b.pref[key] = ev.target.value; b.result = null; render(); } }, opts.map(([v, t]) => h('option', { value: v, selected: b.pref[key] === v, text: t })));
    const tnd = STA.baseline.tendencies(st.summaries, q);
    const reading = STA.baseline.readTrack(profile, b.pref);

    const buildNow = () => {
      b.result = STA.baseline.build(ref, { profile, pref: b.pref, tendencies: tnd, track: b.track, name: 'App baseline – ' + b.track, blocked: STA.library.blocked.set(b.sim, b.car), limits: STA.library.limits.map(b.sim, b.car), contested: STA.library.contested.map(b.sim, b.car) });
      b.result.setup.car = b.car; b.result.setup.carClass = ref.carClass; render();
    };

    view().appendChild(h('section', { class: 'panel' }, [
      h('h2', { text: 'Build a baseline' }),
      h('div', { class: 'form' }, [
        h('label', { class: 'wide' }, ['Start from', h('select', { onchange: (ev) => { b.refId = ev.target.value; b.result = null; render(); } },
          ordered.map((x) => h('option', { value: x.id, selected: x.id === b.refId, text: x.name + ' (' + x.track + ')' + (STA.baseline.isSimBaseline(x) ? ', sim baseline' : '') })))]),
        h('label', { class: 'check' }, [h('input', { type: 'checkbox', checked: STA.baseline.isSimBaseline(ref), onchange: async (ev) => { await STA.library.updateSetup(ref.id, { tags: { simBaseline: ev.target.checked } }); await A().refreshLibrary(); b.result = null; render(); } }), 'This is the sim\'s own baseline']),
      ]),
      h('div', { class: 'form' }, [
        h('label', {}, ['Downforce', prefSel('downforce', [['auto', 'Decide from telemetry'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']])]),
        h('label', {}, ['Surface', prefSel('surface', [['auto', 'Decide from telemetry'], ['smooth', 'Smooth'], ['bumpy', 'Bumpy']])]),
        h('label', {}, ['Corner mix', prefSel('corners', [['auto', 'Decide from telemetry'], ['slow', 'Mostly slow'], ['mixed', 'Mixed'], ['fast', 'Mostly fast']])]),
        h('label', {}, ['How you like the car', prefSel('balance', [['stable', 'Stable, planted rear'], ['neutral', 'Neutral'], ['lively', 'Lively, rotates easily']])]),
      ]),
      h('ul', { class: 'notes' }, reading.why.map((w) => h('li', { text: w })).concat(
        profile ? [] : [h('li', { text: 'There is no telemetry for ' + b.track + ' in this sim yet, so anything left on "Decide from telemetry" uses the middle setting.' })],
        tnd.filter((t) => t.count >= 2).map((t) => h('li', { text: 'Your earlier sessions with this car keep showing: ' + t.title.toLowerCase() + ' (' + t.count + ' sessions). The baseline leans against it.' })))),
      h('div', { class: 'actions' }, [h('button', { class: 'btn', type: 'button', text: 'Build baseline for ' + b.track, onclick: () => buildNow() })]),
    ]));

    if (b.result) {
      const r = b.result;
      view().appendChild(h('section', { class: 'panel' }, [
        h('h2', { text: r.changes.length ? 'Proposed baseline: ' + r.changes.length + (r.changes.length === 1 ? ' change' : ' changes') + ' from "' + ref.name + '"' : 'No changes from "' + ref.name + '"' }),
        r.changes.length ? table([{ key: 'label', label: 'Setting' }, { key: 'from', label: 'Starting value' }, { key: 'to', label: 'Baseline' }, { key: 'text', label: 'Change' }, { key: 'why', label: 'Why' }, { key: 'alt', label: '' }],
          r.changes.map((c) => Object.assign({}, c, { alt: c.key ? h('button', { class: 'link', type: 'button', text: 'Contest', 'aria-label': 'Contest: ' + c.text, title: 'Take this change out and use another way to get the same effect, if there is one',
            onclick: () => { STA.library.contested.add(b.sim, b.car, c.key, 'tradeoff'); buildNow(); } }) : '' })))
          : h('p', { class: 'empty', text: 'With these choices the starting setup already suits the track, so it is the baseline. Change the options above if you want it to differ.' }),
        r.notApplied.length ? h('p', { class: 'hint', text: 'Left out: ' + r.notApplied.map((x) => x.label + ' (' + x.reason + ')').join('; ') + '.' }) : null,
        contestedList(b.sim, b.car, buildNow),
        h('p', { class: 'hint', text: 'Low to medium confidence: general rules, small steps.' }),
        r.changes.length ? h('div', { class: 'actions' }, [h('button', { class: 'btn', type: 'button', text: 'Save baseline and compare with the starting setup', onclick: async () => {
          await STA.library.saveSetup(r.setup, { userNamed: true }); await A().refreshLibrary();
          ui().diffIds = [ref.id, r.setup.id]; st.tab = 'setups'; A().say('ok', 'Saved "' + r.setup.name + '".'); A().renderAll();
        } })]) : null,
      ]));
    }
  }

  function renderSetups() {
    const st = A().state, s = A().active(), all = st.setups.slice();
    const f = ui().setupFilter || (ui().setupFilter = { sim: s ? s.meta.sim : '', car: s ? s.meta.car : '', track: '' });
    const ids = ui().diffIds || (ui().diffIds = []);
    const uniq = (arr) => Array.from(new Set(arr.filter(Boolean))).sort();
    const shown = all.filter((x) => (!f.sim || x.sim === f.sim) && (!f.car || STA.library.sameCar(x.car, f.car)) && (!f.track || STA.library.sameTrack(x.track, f.track)) || ids.indexOf(x.id) >= 0)
      .sort((a, b) => ((b.usage && b.usage.lastUsed) || b.createdAt || 0) - ((a.usage && a.usage.lastUsed) || a.createdAt || 0));
    const fsel = (key, label, opts) => h('label', {}, [label, h('select', { onchange: (ev) => { f[key] = ev.target.value; render(); } }, [h('option', { value: '', text: 'All' })].concat(opts.map(([v, t]) => h('option', { value: v, selected: f[key] === v, text: t }))))]);
    const srcText = { telemetry: 'From telemetry', file: 'Setup file', advice: 'From setup advice', baseline: 'App baseline' };
    const impIn = h('input', { type: 'file', accept: '.json', hidden: true, onchange: (ev) => { A().addFiles(ev.target.files); ev.target.value = ''; } });

    const rows = shown.map((x) => ({
      pick: h('input', { type: 'checkbox', 'aria-label': 'Compare ' + x.name, checked: ids.indexOf(x.id) >= 0, onchange: (ev) => { const i = ids.indexOf(x.id); if (ev.target.checked && i < 0) ids.push(x.id); if (!ev.target.checked && i >= 0) ids.splice(i, 1); render(); } }),
      name: h('span', {}, [h('b', { text: x.name }), STA.baseline.isSimBaseline(x) ? h('span', { class: 'tag', text: 'sim baseline' }) : null, x.status ? h('span', { class: 'tag', text: x.status }) : null]),
      sim: A().simName(x.sim), car: x.car || '', track: x.track || '', src: srcText[x.source] || x.source || '',
      used: x.usage && x.usage.lastUsed ? A().dateText(x.usage.lastUsed) : '', best: x.usage && x.usage.bestLap ? U.fmtLap(x.usage.bestLap) : '',
      act: h('span', { class: 'rowacts' }, [
        h('button', { class: 'link', type: 'button', text: 'Rename', onclick: async () => { const n = prompt('Name for this setup', x.name); if (n && n.trim()) { await STA.library.updateSetup(x.id, { name: n.trim(), userNamed: true }); await A().refreshLibrary(); render(); } } }),
        h('button', { class: 'link', type: 'button', text: 'Set track', onclick: async () => { const n = prompt('Track this setup is for', x.track || ''); if (n && n.trim()) { await STA.library.updateSetup(x.id, { track: n.trim() }); await A().refreshLibrary(); render(); } } }),
        h('button', { class: 'link', type: 'button', text: STA.baseline.isSimBaseline(x) && x.tags && x.tags.simBaseline ? 'Unmark baseline' : 'Mark as sim baseline', onclick: async () => { await STA.library.updateSetup(x.id, { tags: { simBaseline: !(x.tags && x.tags.simBaseline) } }); await A().refreshLibrary(); render(); } }),
        h('button', { class: 'link danger', type: 'button', text: 'Delete', onclick: async () => { if (!confirm('Delete "' + x.name + '" from the library?')) return; await STA.library.removeSetup(x.id); const i = ids.indexOf(x.id); if (i >= 0) ids.splice(i, 1); await A().refreshLibrary(); render(); } }),
      ]),
    }));

    const lapSetups = (() => { const idsOf = Array.from(new Set(A().overlayLaps().filter((l) => l.session.setup).map((l) => l.session.setup.id))); return idsOf.length >= 2 ? idsOf : null; })();
    view().appendChild(h('section', { class: 'panel' }, [
      h('div', { class: 'panel-head' }, [h('h2', { text: 'Setup library' }), h('div', { class: 'tools' }, [
        lapSetups ? h('button', { class: 'btn ghost', type: 'button', text: 'Compare the ' + lapSetups.length + ' setups of the overlaid laps', onclick: () => { ui().diffIds = lapSetups; render(); } }) : null,
        h('button', { class: 'btn ghost', type: 'button', text: 'Export library', onclick: async () => download('setup-library.json', JSON.stringify(await STA.library.exportAll(), null, 1), 'application/json') }),
        h('button', { class: 'btn ghost', type: 'button', text: 'Import library', onclick: () => impIn.click() }), impIn,
      ])]),
      h('div', { class: 'form' }, [
        fsel('sim', 'Sim', [['iracing', 'iRacing'], ['lmu', 'Le Mans Ultimate']]),
        fsel('car', 'Car', uniq(all.filter((x) => !f.sim || x.sim === f.sim).map((x) => x.car)).map((c) => [c, c])),
        fsel('track', 'Track', uniq(all.filter((x) => !f.sim || x.sim === f.sim).map((x) => x.track)).map((c) => [c, c])),
      ]),
      all.length ? (rows.length ? table([{ key: 'pick', label: 'Compare' }, { key: 'name', label: 'Setup' }, { key: 'sim', label: 'Sim' }, { key: 'car', label: 'Car' }, { key: 'track', label: 'Track' },
        { key: 'src', label: 'Source' }, { key: 'used', label: 'Last used' }, { key: 'best', label: 'Best lap', num: true }, { key: 'act', label: '' }], rows)
        : h('p', { class: 'empty', text: 'No setups match these filters.' }))
        : h('p', { class: 'empty', text: 'The library is empty. Every telemetry file you load adds the setup that was on the car. You can also drop .svm files or scan your setup folders from the panel on the left.' }),
      h('p', { class: 'hint', text: 'Tick two or more setups to see how they differ. The first one ticked is the reference. The library is stored in this browser on this computer' + (STA.library.persistent === false ? ' for this visit only' : '') + '; use Export library to back it up or move it.' }),
    ]));

    const picked = ids.map((id) => all.find((x) => x.id === id)).filter(Boolean);
    if (picked.length < 2) return;
    const refS = picked[0], onlyDiff = ui().onlyDiff !== false, hideCalc = ui().hideCalc !== false;
    const diffs = picked.slice(1).map((x) => STA.setup.diff(refS, x));
    const order = [], seen = new Map();
    diffs.forEach((d, k) => d.forEach((r) => { if (!seen.has(r.id)) { seen.set(r.id, { id: r.id, section: r.section, label: r.label, derived: r.derived, ref: r.a, cells: [] }); order.push(r.id); } const e = seen.get(r.id); if (r.a != null) e.ref = r.a; e.cells[k] = r; }));
    let nDiff = 0;
    const out = [];
    for (const id of order) {
      const e = seen.get(id), changed = e.cells.some((c) => c && c.changed);
      if (hideCalc && e.derived) continue;
      if (changed) nDiff++;
      if (onlyDiff && !changed) continue;
      const row = { section: e.section, label: e.label, ref: e.ref == null ? 'not in this setup' : e.ref, _cell: {} };
      picked.slice(1).forEach((x, k) => {
        const c = e.cells[k];
        row['v' + k] = !c ? '' : c.b == null ? 'not in this setup' : c.b;
        row['d' + k] = !c || !c.changed ? '' : U.isNum(c.numDelta) && c.numDelta !== 0 ? U.fmtDelta(c.numDelta, Math.abs(c.numDelta) < 1 ? 2 : 1) + (c.unit ? ' ' + c.unit : '')
          : c.stepDelta ? Math.abs(c.stepDelta) + (Math.abs(c.stepDelta) === 1 ? ' step ' : ' steps ') + (c.stepDelta > 0 ? 'up' : 'down') : c.onlyIn ? '' : 'changed';
        if (c && c.changed) row._cell['v' + k] = 'diff';
      });
      out.push(row);
    }
    const cols = [{ key: 'section', label: 'Group' }, { key: 'label', label: 'Setting' }, { key: 'ref', label: refS.name + ' (reference)' }];
    picked.slice(1).forEach((x, k) => { cols.push({ key: 'v' + k, label: x.name }); cols.push({ key: 'd' + k, label: 'Change', num: true }); });
    const mismatch = picked.some((x) => x.sim !== refS.sim) ? 'These setups are from different sims, so their settings do not line up.' : picked.some((x) => !STA.library.sameCar(x.car, refS.car)) ? 'These setups are for different cars, so some settings will not line up.' : '';
    view().appendChild(h('section', { class: 'panel' }, [
      h('div', { class: 'panel-head' }, [h('h2', { text: nDiff + (nDiff === 1 ? ' setting differs' : ' settings differ') }), h('div', { class: 'tools' }, [
        h('label', { class: 'check' }, [h('input', { type: 'checkbox', checked: onlyDiff, onchange: (ev) => { ui().onlyDiff = ev.target.checked; render(); } }), 'Only differences']),
        h('label', { class: 'check' }, [h('input', { type: 'checkbox', checked: hideCalc, onchange: (ev) => { ui().hideCalc = ev.target.checked; render(); } }), 'Hide readings the sim calculates']),
        h('button', { class: 'btn ghost', type: 'button', text: 'Save as CSV', onclick: () => download('setup-differences.csv', U.csv([cols.map((c) => c.label)].concat(out.map((r) => cols.map((c) => r[c.key]))))) }),
      ])]),
      mismatch ? h('p', { class: 'lapwarn', text: mismatch }) : null,
      out.length ? table(cols, out, { cls: 'diff', tall: true }) : h('p', { class: 'empty', text: 'These setups are identical in every setting.' }),
    ]));
  }

  function render() {
    clear();
    const tab = STA.app.state.tab;
    ({ compare: renderCompare, map: renderMap, tables: renderTables, library: renderLibrary, advice: renderAdvice, technique: renderTechnique, baseline: renderBaseline, setups: renderSetups }[tab] || renderCompare)();
  }

  function highlight(letter) { for (const c of live) if (c.setHighlight) c.setHighlight(letter); }

  STA.views = { render, highlight };
})(typeof window !== 'undefined' ? window : globalThis);
