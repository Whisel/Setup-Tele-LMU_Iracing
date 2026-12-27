(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});
  const U = STA.util;

  const FLAT = 0.95, NEAR_FLAT = 0.9, BRAKE = 0.05, DIP = 1.5, SMOOTH_M = 10, APART_M = 80, EDGE_M = 40, END_S = 0.5, HELD_S = 1.5, GAP_S = 0.15, APPLY = 0.2, INSIDE_M = 30;
  const PULL_G = 0.8, PULL_ARM_M = 20, MIN_PULL = 20, MIN_RUN = 4, PULL_REAL = 0.1;
  const WORTH = 0.08, OWN_WORTH = 0.08, LATER_M = 5, FLAT_M = 8, FASTER = 2, STEP_M = 10, LIFTED = 0.8, REAL_STOP = 0.15, BOARD_M = 150, ENTRY = 5, BIG_SPEED = 10, BIG_FLAT_M = 30, HABIT_PART = 0.4;
  const kmh = (v) => v * 3.6;
  const flat = (g, i) => g.throttle[i] >= FLAT && g.brake[i] < 0.03;

  function dips(g) {
    const v = U.smooth(g.speed, Math.max(1, Math.round(SMOOTH_M / g.step))), out = [];
    let hi = v[0], lo = v[0], at = 0, down = false;
    for (let i = 1; i < g.n; i++) {
      if (!down) {
        if (v[i] > hi) hi = v[i];
        else if (hi - v[i] >= DIP) { down = true; lo = v[i]; at = i; }
      } else if (v[i] < lo) { lo = v[i]; at = i; }
      else if (v[i] - lo >= DIP) { out.push(at); down = false; hi = v[i]; }
    }
    if (down && at < g.n - 1 - 100 / g.step) out.push(at);
    return out;
  }

  const lowThrottle = (g, a, b) => { let v = 1; for (let i = Math.max(0, a); i <= Math.min(g.n - 1, b); i++) if (g.throttle[i] < v) v = g.throttle[i]; return v; };
  const peakAt = (g, a, b) => { let v = -1, at = a; for (let i = a; i <= b; i++) if (g.speed[i] >= v) { v = g.speed[i]; at = i; } return at; };
  const lowAt = (g, a, b) => { let v = Infinity, at = a; for (let i = a; i <= b; i++) if (g.speed[i] < v) { v = g.speed[i]; at = i; } return at; };

  function points(g, r) {
    const near = Math.round(APART_M / r.step), edge = Math.round(EDGE_M / r.step), rd = dips(r), gd = dips(g), out = rd.map((i) => ({ i, own: false }));
    gd.forEach((i, k) => {
      const top = peakAt(g, k ? gd[k - 1] : 0, i);
      if (!rd.some((q) => Math.abs(q - i) < near) && lowThrottle(r, top - edge, i + edge) >= NEAR_FLAT) out.push({ i, own: true });
    });
    return out.sort((x, y) => x.i - y.i);
  }

  function flatFrom(g, from, to) {
    for (let i = from; i <= to; i++) {
      if (!flat(g, i)) continue;
      let last = i;
      for (let q = i; q <= to; q++) { if (flat(g, q)) last = q; else if (g.t[q] - g.t[last] > GAP_S) break; }
      if (g.t[last] - g.t[i] >= HELD_S || g.t[to] - g.t[last] <= END_S) return i;
      i = last;
    }
    return null;
  }

  function liftAfter(g, on, end) {
    if (on == null) return null;
    const to = end - Math.round(EDGE_M / g.step); let at = null, v = LIFTED;
    for (let i = on; i <= to; i++) if (g.throttle[i] < v) { v = g.throttle[i]; at = i; }
    return at;
  }

  function brakeFrom(g, top, slow) {
    let at = top; for (let i = top; i <= slow; i++) if (g.brake[i] > g.brake[at]) at = i;
    const peak = g.brake[at], need = Math.max(BRAKE, APPLY * peak);
    if (peak <= BRAKE) return { at: null, peak };
    let first = at; for (let q = at; q >= top; q--) { if (g.brake[q] >= need) first = q; else if (g.t[first] - g.t[q] > GAP_S) break; }
    return { at: first, peak };
  }

  function reading(g, top, slow, end) {
    const o = { top, slow, end, min: g.speed[slow], on: flatFrom(g, slow, end), brakeAt: null, peak: 0, gear: g.gear ? Math.round(g.gear[slow]) : null, low: lowThrottle(g, top, slow), exit: g.speed[end] };
    const b = brakeFrom(g, top, slow); o.brakeAt = b.at; o.peak = b.peak;
    return o;
  }

  function pull(g, r) {
    const w = Math.round(PULL_ARM_M / g.step), saved = new Float64Array(g.n), none = { saved, total: 0, accel: 0, straights: 0 };
    const acc = (h, i) => (h.speed[i + w] * h.speed[i + w] - h.speed[i - w] * h.speed[i - w]) / (4 * w * h.step);
    const ok = (h, i) => { for (let q = i - w; q <= i + w; q += 4) if (!flat(h, q) || (h.latG && Math.abs(h.latG[q]) > PULL_G)) return false; return true; };
    const at = [];
    for (let i = w; i < g.n - w; i += 5) if (ok(g, i) && ok(r, i)) at.push(i);
    if (at.length < MIN_PULL) return none;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const i of at) { const x = g.speed[i], y = acc(g, i); sx += x; sy += y; sxx += x * x; sxy += x * y; }
    const den = at.length * sxx - sx * sx, slope = den > 0 ? Math.min(0, (at.length * sxy - sx * sy) / den) : 0, runs = [];
    let prev = -Infinity;
    for (const i of at) { if (i - prev > 2 * w) runs.push([]); runs[runs.length - 1].push(acc(r, i) - acc(g, i) - slope * (r.speed[i] - g.speed[i])); prev = i; }
    const long = runs.filter((x) => x.length >= MIN_RUN).map((x) => U.median(x));
    if (long.length < 2) return none;
    const accel = U.median(long), same = long.filter((x) => Math.sign(x) === Math.sign(accel)).length;
    if (Math.abs(accel) < PULL_REAL || same < 0.75 * long.length) return none;
    let extra = 0, tot = 0;
    for (let i = 1; i < g.n; i++) {
      if (flat(g, i)) { const v = g.speed[i]; extra += 2 * (accel + slope * (Math.sqrt(Math.max(1, v * v + extra)) - v)) * g.step; tot += g.step / v - g.step / Math.sqrt(Math.max(1, v * v + extra)); } else extra = 0;
      saved[i] = tot;
    }
    return { saved, total: tot, accel, straights: long.length };
  }

  function nameOf(corners, a, b) {
    const hit = corners.filter((c) => c.b >= a && c.a <= b);
    if (hit.length) return hit.length > 1 ? hit[0].name + '–' + hit[hit.length - 1].name : hit[0].name;
    const m = (a + b) / 2;
    return corners.reduce((x, c) => (Math.abs(c.apex - m) < Math.abs(x.apex - m) ? c : x), corners[0]).name;
  }

  function compare(g, r, corners, opts) {
    const o = opts || {}, n = g.n, p = o.same ? { saved: new Float64Array(n), total: 0, accel: 0, straights: 0 } : pull(g, r), pts = o.pts || points(g, r), rows = [], near = Math.round(APART_M / g.step);
    pts.forEach((pt, k) => {
      const from = k ? pts[k - 1].i : 0, to = k < pts.length - 1 ? pts[k + 1].i : n - 1;
      const rTop = peakAt(r, from, pt.i), rEnd = peakAt(r, pt.i, to), gTop0 = peakAt(g, from, pt.i);
      const slow = lowAt(g, Math.min(gTop0, rTop), Math.max(pt.i, Math.min(rEnd, pt.i + near))), gTop = peakAt(g, from, slow), gEnd = peakAt(g, slow, to);
      rows.push({ own: pt.own, start: Math.min(rTop, gTop), flatRef: lowThrottle(r, gTop - Math.round(EDGE_M / g.step), slow + Math.round(EDGE_M / g.step)) >= NEAR_FLAT, mine: reading(g, gTop, slow, gEnd), ref: reading(r, rTop, lowAt(r, rTop, Math.min(rEnd, pt.i + near)), rEnd) });
    });
    const edge = Math.round(EDGE_M / g.step);
    rows.forEach((x, k) => {
      const at = liftAfter(g, x.mine.on, x.mine.end);
      x.lift = at != null && x.ref.on != null && x.ref.on < at - edge && lowThrottle(r, at - edge, at + edge) >= NEAR_FLAT ? { at, low: lowThrottle(g, at - edge, at + edge), name: nameOf(corners, at, at) } : null;
      const s = o.cuts ? o.cuts[k] : x.start, e = o.cuts ? o.cuts[k + 1] : k < rows.length - 1 ? Math.max(s, rows[k + 1].start) : n - 1;
      const D = (i, j) => (g.t[j] - g.t[i]) - (r.t[j] - r.t[i]), P = (i, j) => p.saved[j] - p.saved[i];
      const m = Math.min(e, Math.max(s, x.ref.slow)), on = Math.min(e, Math.max(m, x.mine.on || m, x.ref.on || m));
      const first = Math.min(x.mine.brakeAt == null ? x.mine.slow : x.mine.brakeAt, x.ref.brakeAt == null ? x.ref.slow : x.ref.brakeAt), last = Math.max(x.mine.slow, x.ref.slow);
      x.inside = corners.map((c) => ({ c, i: c.apex })).filter((q) => q.i >= first && q.i < last - INSIDE_M / g.step).map((q) => ({ c: q.c, i: q.i, mine: g.speed[q.i], ref: r.speed[q.i] }));
      x.s = s; x.e = e; x.name = nameOf(corners, first, last);
      x.lost = D(s, e); x.car = P(s, e); x.driver = x.lost - x.car;
      x.inn = D(s, m) - P(s, m); x.out = D(m, on) - P(m, on); x.run = D(on, e) - P(on, e);
    });
    const seen = {};
    for (const x of rows) { seen[x.name] = (seen[x.name] || 0) + 1; if (seen[x.name] === 2) x.name += ', second part'; else if (seen[x.name] > 2) x.name += ', part ' + seen[x.name]; }
    const s0 = rows.length ? rows[0].s : 0, line = (g.t[s0] - g.t[0]) - (r.t[s0] - r.t[0]);
    return { rows, pull: p, line, lineCar: p.saved[s0], pts, cuts: rows.map((x) => x.s).concat(n - 1) };
  }

  function own(grids, best, corners) {
    const g = grids[best], base = compare(g, g, corners, { same: true }), opts = { same: true, pts: base.pts, cuts: base.cuts };
    const all = grids.map((h, i) => (i === best ? base : compare(g, h, corners, opts)));
    return { rows: base.rows.map((x, k) => { let q = best; for (let i = 0; i < all.length; i++) if (all[i].rows[k].lost > all[q].rows[k].lost) q = i; return Object.assign({}, all[q].rows[k], { from: q }); }), pts: base.pts, cuts: base.cuts };
  }

  const MEASURE = { flat: (x) => x.low, brake: (x, g) => (x.brakeAt == null ? null : g.d[x.brakeAt]), speed: (x) => kmh(x.min), power: (x, g) => (x.on == null ? null : -g.d[x.on]) };
  const ORDER = { inn: ['flat', 'speed', 'brake'], linked: ['flat', 'entry', 'brake', 'speed'], out: ['flat', 'speed', 'power', 'brake'], run: ['flat', 'speed', 'power', 'brake'] };
  const near5 = (m) => Math.round(m / 5) * 5;

  function differences(x, g, corners, mineOnly) {
    const m = x.mine, r = x.ref, out = {}, dv = kmh(r.min) - kmh(m.min), who = mineOnly ? 'your quicker pass' : 'the quicker lap';
    const before = (i) => { const c = corners.find((q) => q.b >= i), w = c ? near5(g.d[c.a] - g.d[i]) : 0; return c && Math.abs(w) <= BOARD_M ? { w, c } : null; };
    const place = (q) => (q.w === 0 ? 'where ' + q.c.name + ' starts' : 'about ' + Math.abs(q.w) + ' m ' + (q.w > 0 ? 'before ' : 'into ') + q.c.name);
    if (x.flatRef && m.low < LIFTED) out.flat = { act: 'stay flat', say: 'You drop to ' + Math.round(Math.max(0, m.low) * 100) + '% throttle, ' + who + ' does not lift', then: 'Work up to it: lift a little less each lap.', gap: 1 - m.low };
    else if (x.lift) out.flat = { act: 'stay flat through ' + x.lift.name, say: 'You lift to ' + Math.round(Math.max(0, x.lift.low) * 100) + '% throttle there, ' + who + ' does not', then: 'Work up to it: lift a little less each lap.', at: x.lift.at, gap: 1 - x.lift.low };
    let soft = '';
    if (m.brakeAt != null && r.brakeAt != null && m.peak >= REAL_STOP && r.peak >= REAL_STOP) {
      const d = g.d[r.brakeAt] - g.d[m.brakeAt], p = before(m.brakeAt), q = before(r.brakeAt), at = p && q && p.c === q.c && p.w !== q.w ? 'Brake ' + place(q) + ', not ' + (p.w * q.w > 0 ? Math.abs(p.w) + ' m' : place(p).replace('about ', '')) : 'Brake ' + Math.round(Math.abs(d)) + ' m ' + (d > 0 ? 'later' : 'earlier');
      if (d >= LATER_M) out.brake = { act: 'brake ' + Math.round(d) + ' m later', say: at + (dv <= -FASTER ? ' (' + who + ' is ' + Math.round(-dv) + ' km/h slower at the slowest point)' : ''), then: d > 1.5 * STEP_M ? 'Move the brake point ' + STEP_M + ' m at a time.' : '' };
      else if (d <= -LATER_M) soft = 'It gets there by braking ' + Math.round(-d) + ' m earlier' + (m.peak - r.peak >= 0.1 ? ' and lighter (' + Math.round(r.peak * 100) + '% pedal, not ' + Math.round(m.peak * 100) + '%)' : '') + '.';
    }
    const w = (x.inside || []).reduce((a, q) => (!a || q.ref - q.mine > a.ref - a.mine ? q : a), null);
    if (w && kmh(w.ref - w.mine) >= ENTRY) out.entry = { act: 'carry ' + Math.round(kmh(w.ref - w.mine)) + ' km/h more through ' + w.c.name, say: Math.round(kmh(w.ref)) + ' km/h in the middle of ' + w.c.name + ', not ' + Math.round(kmh(w.mine)), then: kmh(w.ref - w.mine) >= BIG_SPEED ? 'Build up to it, a few km/h each lap.' : '', at: w.i, gap: kmh(w.ref - w.mine) };
    if (dv >= FASTER) out.speed = { act: 'carry ' + Math.round(dv) + ' km/h more', say: Math.round(kmh(r.min)) + ' km/h at the slowest point, not ' + Math.round(kmh(m.min)), then: soft + (dv >= BIG_SPEED ? (soft ? ' ' : '') + 'Build up to it, a few km/h each lap.' : '') };
    if (m.on != null && r.on != null) {
      const on = g.d[m.on] - g.d[r.on], after = (q) => near5(g.d[q.on] - g.d[q.slow]);
      if (on >= FLAT_M) out.power = { act: 'full throttle ' + Math.round(on) + ' m earlier', say: after(m) - after(r) >= LATER_M ? (after(r) > 0 ? 'Flat about ' + after(r) + ' m after the slowest point, not ' : 'Flat from the slowest point, not ') + after(m) + ' m' + (after(r) > 0 ? '' : ' after it') : 'Flat ' + Math.round(on) + ' m earlier', then: on >= BIG_FLAT_M ? 'Bring it forward a little each lap.' : '' };
    }
    for (const k of Object.keys(out)) { out[k].key = k; if (out[k].gap == null) out[k].gap = MEASURE[k](r, g) - MEASURE[k](m, g); }
    return out;
  }

  function pick(x, g, corners, mineOnly) {
    const d = differences(x, g, corners, mineOnly), phase = ['inn', 'out', 'run'].reduce((a, k) => (x[k] > x[a] ? k : a), 'inn');
    if (d.entry && d.speed) d.speed.act += ' at the slowest point';
    return ORDER[phase === 'inn' && d.entry ? 'linked' : phase].filter((k) => d[k]).map((k) => d[k]);
  }

  const valueOf = (q, m, g) => (q.key === 'flat' && q.at != null ? lowThrottle(g, q.at - Math.round(EDGE_M / g.step), q.at + Math.round(EDGE_M / g.step)) : q.key === 'entry' ? kmh(g.speed[q.at]) : MEASURE[q.key](m, g));

  function habit(q, x, k, rows, grids) {
    let n = 0, same = 0;
    rows.forEach((o, i) => { const v = valueOf(q, o[k].mine, grids[i]); if (v == null || v !== v) return; n++; if ((q.goal - v) * Math.sign(q.gap) >= HABIT_PART * Math.abs(q.gap)) same++; });
    return { n, same };
  }

  const SURE = ['speed', 'entry'];

  function advise(grids, best, corners, target, upTo) {
    const g = grids[best], base = target ? compare(g, target, corners) : own(grids, best, corners);
    const opts = { pts: base.pts, cuts: base.cuts, same: true }, all = target ? grids.map((h, i) => (i === best ? base.rows : compare(h, target, corners, opts).rows)) : null;
    const items = [], table = [];
    base.rows.forEach((x, k) => {
      const gain = Math.min(x.driver, x.lost), row = { name: x.name, lost: x.lost, driver: x.driver, car: x.car, mine: x.mine, ref: x.ref, from: x.from == null ? null : x.from };
      table.push(row);
      if (gain < (target ? WORTH : OWN_WORTH) || (upTo && x.e > upTo * (g.n - 1))) return;
      const list = pick(x, g, corners, !target).map((q) => { q.goal = valueOf(q, x.mine, g) + q.gap; return q; }).map((q) => Object.assign(q, { habit: all ? habit(q, x, k, all, grids) : null })).filter((q) => !q.habit || q.habit.n < 3 || q.habit.same >= q.habit.n / 2);
      if (!list.length) return;
      const lead = list[0], next = list[1] || null, h = lead.habit;
      items.push({ name: x.name, gain, lead, next, from: row.from, habit: h, confidence: h && h.n >= 5 && h.same >= 0.75 * h.n && SURE.indexOf(lead.key) >= 0 ? 'high' : h && h.n >= 3 ? 'medium' : !h && grids.length >= 5 && SURE.indexOf(lead.key) >= 0 ? 'medium' : 'low' });
    });
    items.sort((a, b) => b.gain - a.gain);
    return { items, table, pull: base.pull || null, lost: base.rows.reduce((s, x) => s + x.lost, base.line || 0), driver: base.rows.reduce((s, x) => s + x.driver, (base.line || 0) - (base.lineCar || 0)) };
  }

  STA.coach = { compare, own, differences, pick, advise, valueOf, points, dips, pull, flat, MEASURE };
})(typeof window !== 'undefined' ? window : globalThis);
