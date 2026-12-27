(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});
  const U = STA.util, G = STA.G || 9.81;

  const HZ = 60, MIN_ROWS = 600, MAX_BYTES = 40e6, MIN_COVER = 0.97, NAME_FIT = 0.003, ON_MID = 15, ON_MOST = 40, TOO_FAR = 1.08;
  const NEED = ['Speed', 'LapDistPct', 'Brake', 'Throttle'];
  const TAKE = { Speed: 'speed', Brake: 'brake', Throttle: 'throttle', Gear: 'gear', SteeringWheelAngle: 'steer', LatAccel: 'latG', LongAccel: 'longG', Lat: 'lat', Lon: 'lon', P2PActive: 'p2p', DRSActive: 'drs', RPM: 'rpm' };
  const SCALE = { steer: 180 / Math.PI, latG: 1 / G, longG: 1 / G };
  const num = (v) => (v === 'true' ? 1 : v === 'false' ? 0 : v === '' || v == null ? NaN : +v);

  const looksLike = (text) => { const head = String(text || '').slice(0, 4000).split(/\r?\n/)[0].split(',').map((x) => x.trim()); return NEED.every((k) => head.indexOf(k) >= 0); };

  function fromName(name) {
    const parts = String(name || '').replace(/\.csv$/i, '').replace(/ \(\d+\)$/, '').split(' - ');
    const at = parts.findIndex((p) => /^\d{1,2}\.\d{2}\.\d{3}$/.test(p.trim()));
    if (at < 4 || !/^garage 61$/i.test(parts[0].trim())) return null;
    const m = parts[at].trim().split('.');
    return { driver: parts[1].trim(), car: parts.slice(2, at - 1).join(' - ').trim(), track: parts[at - 1].trim(), time: +m[0] * 60 + +m[1] + +m[2] / 1000 };
  }

  function read(text, name) {
    if (String(text).length > MAX_BYTES) throw new Error('This file is too large to be one lap.');
    if (!looksLike(text)) throw new Error('This .csv is not a lap exported from Garage 61.');
    const lines = String(text).split(/\r?\n/).filter((l) => l.length), head = lines[0].split(',').map((x) => x.trim());
    const cols = Object.keys(TAKE).filter((k) => head.indexOf(k) >= 0).map((k) => ({ i: head.indexOf(k), key: TAKE[k] }));
    const pi = head.indexOf('LapDistPct'), rows = lines.slice(1).map((l) => l.split(','));
    if (rows.length < MIN_ROWS) throw new Error('This lap has too few samples to use.');
    let a = 0, b = rows.length;
    const pct = rows.map((r) => num(r[pi]));
    for (let i = 1; i < Math.min(rows.length, HZ * 5); i++) if (pct[i] < pct[i - 1] - 0.5) a = i;
    for (let i = rows.length - 1; i > Math.max(a, rows.length - HZ * 5); i--) if (pct[i] < pct[i - 1] - 0.5) b = i;
    const f = [], t = [], ch = {}; for (const c of cols) ch[c.key] = [];
    let prev = -1;
    for (let i = a; i < b; i++) {
      const p = pct[i]; if (!(p >= 0 && p <= 1.0001) || p <= prev) continue;
      prev = p; f.push(p); t.push(i / HZ);
      for (const c of cols) ch[c.key].push(num(rows[i][c.i]) * (SCALE[c.key] || 1));
    }
    if (f.length < MIN_ROWS || f[f.length - 1] - f[0] < MIN_COVER) throw new Error('This file does not cover a whole lap.');
    const info = fromName(name) || { driver: '', car: '', track: '', time: null };
    const pace = (i) => f[i + HZ] - f[i], lead = f[0] / Math.max(1e-6, pace(0)), tail = (1 - f[f.length - 1]) / Math.max(1e-6, pace(f.length - 1 - HZ));
    const span = t[t.length - 1] - t[0] + lead + tail, t0 = t[0] - lead;
    const whole = f[0] < 0.005 && f[f.length - 1] > 0.995, named = info.time && Math.abs(info.time - span) <= NAME_FIT * span;
    if (info.time && whole && !named) throw new Error('The file name says ' + U.fmtLap(info.time) + ', but the lap inside is ' + U.fmtLap(span) + '. It was probably saved under the wrong name: export it again.');
    const time = named ? info.time : span, k = time / span;
    const out = { f: Float64Array.from(f), t: Float64Array.from(t, (x) => (x - t0) * k) };
    for (const c of cols) if (ch[c.key].filter((x) => x === x).length > 0.9 * f.length) out[c.key] = (c.key === 'lat' || c.key === 'lon' ? Float64Array : Float32Array).from(ch[c.key]);
    for (const c of ['speed', 'brake', 'throttle']) if (!out[c]) throw new Error('This lap is missing its ' + c + ' channel.');
    if (!out.lat || !out.lon) throw new Error('This lap has no position channels, so it cannot be matched to a track.');
    return { id: ['g61', U.slug(info.car), U.slug(info.track), time.toFixed(3)].join('|'), source: 'Garage 61', cars: [], fileName: String(name || ''), driver: info.driver, car: info.car, track: info.track, time, whole, upTo: whole ? 1 : f[f.length - 1], data: out };
  }

  function grid(ref, n, L) {
    const step = L / (n - 1), d = new Float64Array(n), at = new Float64Array(n);
    for (let i = 0; i < n; i++) { d[i] = i * step; at[i] = i / (n - 1); }
    const g = { n, step, d, t: U.interp(ref.data.f, ref.data.t, at, null, Float64Array) };
    g.t[0] = 0; g.t[n - 1] = ref.time;
    for (const k of ['speed', 'brake', 'throttle', 'gear', 'steer', 'latG', 'longG', 'p2p', 'drs', 'rpm']) if (ref.data[k]) g[k] = U.interp(ref.data.f, ref.data[k], at, k === 'gear' || k === 'p2p' || k === 'drs' ? 'step' : null);
    return g;
  }

  const SAME = [['ray ff1600', 'ray formula 1600'], ['super formula lights', 'super formula lights 324'], ['aston martin valkyrie amr-lmh', 'aston martin valkyrie lmh']].map((p) => p.map((t) => U.slug(t)));
  function sameCar(a, b) {
    const x = U.slug(a || ''), y = U.slug(b || '');
    return x !== '' && (x === y || SAME.some((p) => p.indexOf(x) >= 0 && p.indexOf(y) >= 0));
  }

  function onTrack(ref, session) {
    const lap = session.refLap, c = session.ch;
    if (!lap || !c.lat || !c.lon || !(session.trackLen > 0)) return false;
    const R = 6371000 * Math.PI / 180, off = [], d = ref.data, every = Math.max(1, Math.round(d.f.length / 200));
    let i = lap.i0;
    for (let q = 0; q < d.f.length; q += every) {
      const at = lap.dBase + d.f[q] * session.trackLen;
      while (i < lap.i1 && c.distU[i] < at) i++;
      off.push(Math.hypot((d.lat[q] - c.lat[i]) * R, (d.lon[q] - c.lon[i]) * R * Math.cos(d.lat[q] * Math.PI / 180)));
    }
    return U.median(off) <= ON_MID && U.percentile(off, 0.9) <= ON_MOST;
  }

  function choose(refs, session) {
    const out = { use: null, here: [] }, best = session.bestLap ? session.bestLap.time : null, w = session.meta.weather && session.meta.weather.category;
    if (session.meta.sim !== 'iracing' || !best) return out;
    for (const ref of refs || []) {
      if (!onTrack(ref, session)) continue;
      const car = sameCar(ref.car, session.meta.car) || (ref.cars || []).indexOf(U.slug(session.meta.car)) >= 0;
      const state = !car ? 'car' : w && w !== 'dry' && w !== 'unknown' ? 'wet' : ref.time >= best ? 'slower' : best > ref.time * TOO_FAR ? 'far' : 'use';
      out.here.push({ ref, state });
    }
    out.here.sort((a, b) => a.ref.time - b.ref.time);
    const u = out.here.find((x) => x.state === 'use'); out.use = u ? u.ref : null;
    return out;
  }

  STA.garage61 = { looksLike, fromName, read, grid, sameCar, onTrack, choose };
})(typeof window !== 'undefined' ? window : globalThis);
