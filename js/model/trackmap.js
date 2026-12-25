(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});
  const U = STA.util, G = STA.G || 9.81, S = () => STA.session;

  const STORE = 'sta-tracks', V = 1;
  const RADIUS_M = 350, GAP_M = 25, MIN_M = 15, MIN_TURN_DEG = 12, SMOOTH_M = 25;
  const FIT_LEN = 0.01, SETTLED_LAPS = 3, MAX_LAPS = 12, NEAR_BEST = 1.05, OUTLINE_M = 20;
  const DEG = Math.PI / 180, R_EARTH = 6371000;

  let mem = null;
  function all() {
    if (mem) return mem;
    try { mem = JSON.parse(root.localStorage.getItem(STORE) || '{}'); } catch (e) { mem = {}; }
    if (!plain(mem)) mem = {};
    for (const id of Object.keys(mem)) if (!valid(mem[id])) delete mem[id];
    return mem;
  }
  function save() { try { root.localStorage.setItem(STORE, JSON.stringify(all())); return true; } catch (e) { return false; } }
  const plain = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const nums = (a, n) => Array.isArray(a) && a.length === n && a.every((v) => U.isNum(v));
  const valid = (m) => plain(m) && m.v === V && !!m.id && typeof m.id === 'string' && !!m.key && typeof m.key === 'string' && typeof m.track === 'string' && typeof m.sim === 'string' && m.length > 0 && U.isNum(m.laps)
    && Array.isArray(m.corners) && m.corners.length > 0 && m.corners.every((c) => plain(c) && c.f0 >= 0 && c.f1 <= 1 && c.f1 > c.f0 && c.fa >= c.f0 && c.fa <= c.f1 && (c.dir === 'L' || c.dir === 'R'))
    && plain(m.cars) && Object.values(m.cars).every((c) => plain(c) && U.isNum(c.laps) && nums(c.kmh, m.corners.length))
    && (m.outline == null || (plain(m.outline) && Array.isArray(m.outline.x) && m.outline.x.length > 2 && nums(m.outline.x, m.outline.x.length) && nums(m.outline.y, m.outline.x.length)))
    && (m.geo == null || (plain(m.geo) && U.isNum(m.geo.lat0) && U.isNum(m.geo.lon0)));
  const keyOf = (sim, track) => sim + '|' + U.slug(track);
  const bandOf = (kmh) => (kmh < 100 ? 'low' : kmh < 160 ? 'medium' : 'high');

  function lapsFor(session) {
    const timed = session.laps.filter((l) => l.complete && l.valid).sort((a, b) => a.time - b.time);
    if (timed.length) return timed.filter((l) => l.time <= timed[0].time * NEAR_BEST).slice(0, MAX_LAPS);
    return session.refLap ? [session.refLap] : [];
  }

  const usableLaps = (session) => lapsFor(session).filter((l) => l.valid).length;

  function gridsFor(session) {
    return lapsFor(session).map((l) => {
      const had = session._grids.has(l.idx), g = S().lapGrid(session, l);
      if (!had && l !== session.refLap) session._grids.delete(l.idx);
      return g;
    });
  }

  function curvature(grids) {
    const n = grids[0].n, w = Math.max(3, Math.round(SMOOTH_M / grids[0].step)), rows = grids.map((g) => {
      const k = new Float64Array(n);
      for (let i = 0; i < n; i++) { const v = Math.max(8, g.speed[i]), a = g.latG[i]; k[i] = a === a && v === v ? (a * G) / (v * v) : 0; }
      return U.smooth(k, w);
    });
    if (rows.length === 1) return rows[0];
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = U.median(rows.map((r) => r[i]));
    return out;
  }

  function regions(k, step) {
    const n = k.length, thr = 1 / RADIUS_M, low = thr / 2, regs = [];
    for (let i = 0; i < n; i++) {
      if (Math.abs(k[i]) <= thr) continue;
      const sg = Math.sign(k[i]); let j = i;
      while (j + 1 < n && Math.abs(k[j + 1]) > thr && Math.sign(k[j + 1]) === sg) j++;
      const p = regs[regs.length - 1];
      if (p && p.sg === sg && (i - p.b) * step < GAP_M) p.b = j; else regs.push({ a: i, b: j, sg });
      i = j;
    }
    const kept = regs.filter((r) => (r.b - r.a) * step >= MIN_M);
    kept.forEach((r, q) => {
      const lo = q ? kept[q - 1].b + 1 : 0, hi = q < kept.length - 1 ? kept[q + 1].a - 1 : n - 1;
      while (r.a > lo && Math.abs(k[r.a - 1]) > low && Math.sign(k[r.a - 1]) === r.sg) r.a--;
      while (r.b < hi && Math.abs(k[r.b + 1]) > low && Math.sign(k[r.b + 1]) === r.sg) r.b++;
      let turn = 0, peak = 0, sum = 0; r.apex = r.a;
      for (let i = r.a; i <= r.b; i++) { const x = Math.abs(k[i]); turn += x * step; if (x > peak) peak = x; }
      for (let i = r.a; i <= r.b; i++) { sum += Math.abs(k[i]) * step; if (sum >= turn / 2) { r.apex = i; break; } }
      r.deg = turn / DEG; r.radius = 1 / peak;
    });
    return kept.filter((r) => r.deg >= MIN_TURN_DEG);
  }

  function speedsOf(corners, grids) {
    return corners.map((c) => +U.median(grids.map((g) => {
      const a = Math.round(c.f0 * (g.n - 1)), b = Math.round(c.f1 * (g.n - 1)); let v = Infinity;
      for (let i = a; i <= b; i++) if (g.speed[i] < v) v = g.speed[i];
      return v * 3.6;
    })).toFixed(1));
  }

  function outlineOf(session, grids) {
    const g = grids[0];
    if (!g.x || !g.y) return null;
    const m = Math.max(12, Math.round((g.n * g.step) / OUTLINE_M)), x = [], y = [];
    for (let q = 0; q < m; q++) {
      const i = Math.round((q / m) * (g.n - 1)), px = U.median(grids.map((h) => h.x[i])), py = U.median(grids.map((h) => h.y[i]));
      if (!(px === px) || !(py === py)) return null;
      x.push(Math.round(px)); y.push(Math.round(py));
    }
    return { x, y };
  }

  function build(session) {
    if (!session.refLap || !usableLaps(session)) return null;
    const grids = gridsFor(session);
    if (!grids[0].latG) return null;
    const n = grids[0].n, corners = regions(curvature(grids), grids[0].step).map((r) => ({ f0: +(r.a / (n - 1)).toFixed(6), f1: +(r.b / (n - 1)).toFixed(6), fa: +(r.apex / (n - 1)).toFixed(6), dir: r.sg > 0 ? 'L' : 'R', deg: Math.round(r.deg), radius: Math.round(r.radius) }));
    const key = keyOf(session.meta.sim, session.trackName);
    return {
      v: V, id: key + '|' + Math.round(session.trackLen), key, sim: session.meta.sim, track: session.trackName, trackId: session.meta.trackId || null, turns: session.meta.trackTurns || null,
      length: +session.trackLen.toFixed(1), geo: session.meta.geo || null, corners, outline: outlineOf(session, grids), laps: usableLaps(session), from: session.meta.fileName || '', builtAt: Date.now(),
      cars: { [U.slug(session.meta.car)]: carEntry(session, corners, grids) },
    };
  }
  const carEntry = (session, corners, grids) => ({ name: session.meta.car, laps: usableLaps(session), kmh: speedsOf(corners, grids) });

  const fits = (m, key, length, trackId) => m.key === key && Math.abs(m.length - length) <= FIT_LEN * m.length && !(m.trackId && trackId && m.trackId !== trackId);
  function find(session) {
    const L = session.trackLen;
    return Object.values(all()).filter((m) => fits(m, keyOf(session.meta.sim, session.trackName), L, session.meta.trackId)).sort((a, b) => Math.abs(a.length - L) - Math.abs(b.length - L))[0] || null;
  }

  function align(session, map) {
    if (session.trackLen !== map.length) { session.trackLen = map.length; session._grids.clear(); }
    const a = map.geo, b = session.meta.geo, ch = session.ch;
    if (!a || !b || !ch.x || (a.lat0 === b.lat0 && a.lon0 === b.lon0)) return;
    const k = Math.cos(a.lat0 * DEG) / Math.cos(b.lat0 * DEG), dx = (b.lon0 - a.lon0) * DEG * R_EARTH * Math.cos(a.lat0 * DEG), dy = (b.lat0 - a.lat0) * DEG * R_EARTH;
    for (let i = 0; i < ch.x.length; i++) { ch.x[i] = ch.x[i] * k + dx; ch.y[i] += dy; }
    session.meta.geo = { lat0: a.lat0, lon0: a.lon0 }; session._grids.clear();
  }

  function use(session, map) {
    align(session, map);
    const g = S().lapGrid(session, session.refLap), car = map.cars[U.slug(session.meta.car)], n = g.n;
    session.corners = map.corners.map((c, i) => {
      const a = Math.round(c.f0 * (n - 1)), b = Math.round(c.f1 * (n - 1)), apex = Math.round(c.fa * (n - 1)), kmh = car.kmh[i];
      let peak = 0; for (let q = a; q <= b; q++) { const x = Math.abs(g.latG[q]); if (x > peak) peak = x; }
      return { n: i + 1, name: 'C' + (i + 1), a, b, apex, dir: c.dir, dStart: g.d[a], dEnd: g.d[b], dApex: g.d[apex], apexKmh: kmh, band: bandOf(kmh), peakG: peak };
    });
    session.mapId = map.id;
    S().profileOf(session);
  }

  function apply(session) {
    if (!session || !session.refLap || !(session.trackLen > 0)) return null;
    const usable = usableLaps(session), slug = U.slug(session.meta.car);
    let map = find(session), state = 'used', changed = false, speeds = false;
    if (!map) {
      map = build(session);
      if (!map || !map.corners.length) return null;
      if (all()[map.id]) map.id += '|' + map.trackId;
      all()[map.id] = map; state = 'built'; changed = true;
    } else if (map.laps < SETTLED_LAPS && usable > map.laps) {
      align(session, map);
      const next = build(session);
      if (next && next.corners.length) {
        next.id = map.id;
        map = all()[map.id] = next; state = 'improved'; changed = true;
      }
    }
    const car = map.cars[slug];
    if (!car || (car.laps < SETTLED_LAPS && usable > car.laps)) { align(session, map); map.cars[slug] = carEntry(session, map.corners, gridsFor(session)); changed = true; speeds = !!car; }
    use(session, map);
    const saved = changed ? save() : true;
    return { map, state, speeds, saved };
  }

  const get = (session) => (session && session.mapId ? all()[session.mapId] || null : null);
  const list = () => Object.values(all()).sort((a, b) => a.track.localeCompare(b.track) || a.sim.localeCompare(b.sim));
  function remove(id) { delete all()[id]; save(); }
  function clear() { mem = {}; save(); }
  function importMaps(data) {
    let n = 0;
    for (const id of Object.keys(data || {})) if (valid(data[id]) && !all()[id] && !Object.values(all()).some((m) => fits(m, data[id].key, data[id].length, data[id].trackId))) { all()[id] = data[id]; n++; }
    if (n) save();
    return n;
  }

  STA.tracks = { apply, build, find, get, list, all, remove, clear, importMaps, usableLaps, keyOf, SETTLED_LAPS, FIT_LEN, reset: () => { mem = null; } };
})(typeof window !== 'undefined' ? window : globalThis);
