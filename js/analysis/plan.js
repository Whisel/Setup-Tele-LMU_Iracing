(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});

  const RUNS = 3, GOAL_S = 3.0, GAP_H = 3, MIN_RUNS = 3, MIN_SERIES = 3;
  const TRACK_ROLES = new Set(['brakeBias', 'brakePressure', 'brakeDuct', 'rearWing', 'frontAero', 'rearAeroPart', 'frontAeroPart', 'aeroTrim', 'gear', 'finalDrive', 'pressure', 'tc', 'abs', 'engineBraking']);

  const at = (r) => r.recordedAt || 0;
  const keyOf = (c) => c.role + '|' + (c.axle || '');
  const numOf = (raw) => STA.setup.parseNum(raw).num;
  const comparable = (a, b) => (STA.weather ? STA.weather.comparable(a, b) : true);

  function series(summaries, q) {
    const byTrack = new Map();
    for (const r of summaries || []) {
      if (r.sim !== q.sim || !STA.library.sameCar(r.car, q.car) || !r.bestLap || !r.medianLap || !r.setupId) continue;
      let k = null;
      for (const t of byTrack.keys()) if (STA.library.sameTrack(t, r.track)) { k = t; break; }
      if (k == null) byTrack.set((k = r.track), []);
      byTrack.get(k).push(r);
    }
    const out = [];
    for (const list of byTrack.values()) {
      list.sort((a, b) => at(a) - at(b));
      let cur = null;
      for (const r of list) {
        if (!cur || at(r) - at(cur.runs[cur.runs.length - 1]) > GAP_H * 3600 * 1000) out.push((cur = { track: r.track, runs: [] }));
        cur.runs.push(r);
      }
    }
    return out.sort((a, b) => at(a.runs[0]) - at(b.runs[0]));
  }

  function quickest(runs) {
    return runs.reduce((a, b) => (b.medianLap < a.medianLap ? b : a));
  }

  const queryOf = (session) => ({ sim: session.meta.sim, car: session.meta.car });
  const seriesOf = (all, session) => all.find((s) => s.runs.some((r) => r.id === session.id)) || null;

  function settled(summaries, setups, session) {
    const out = { tracks: 0, need: MIN_SERIES, items: [] };
    if (!session || !session.setup) return out;
    const byId = new Map((setups || []).map((s) => [s.id, s]));
    const all = series(summaries, queryOf(session)), mine = seriesOf(all, session);
    if (!mine) return out;
    const start = at(mine.runs[0]), wx = session.meta.weather;
    const earlier = all.filter((s) => s.runs.length >= MIN_RUNS && at(s.runs[s.runs.length - 1]) < start)
      .map((s) => ({ track: s.track, best: quickest(s.runs) }))
      .filter((e) => byId.has(e.best.setupId) && comparable(e.best.weather, wx));
    out.tracks = earlier.length;
    if (earlier.length < MIN_SERIES) return out;
    const first = byId.get(mine.runs[0].setupId), upTo = mine.runs.slice(1, mine.runs.findIndex((r) => r.id === session.id) + 1);
    const moved = new Set();
    if (first) for (const r of upTo) for (const c of STA.learning.changesBetween(first, r.id === session.id ? session.setup : byId.get(r.setupId) || null)) moved.add(keyOf(c));
    const per = earlier.map((e) => new Map(STA.learning.changesBetween(session.setup, byId.get(e.best.setupId)).map((c) => [keyOf(c), c])));
    for (const [k, c0] of per[0]) {
      if (TRACK_ROLES.has(c0.role) || moved.has(k)) continue;
      const list = per.map((m) => m.get(k));
      if (list.some((c) => !c || c.dir !== c0.dir)) continue;
      const vals = list.map((c, j) => ({ v: numOf(c.to), to: c.to, track: earlier[j].track }));
      const cur = numOf(c0.from);
      if (cur == null || vals.some((x) => x.v == null)) continue;
      const sorted = vals.slice().sort((a, b) => a.v - b.v), n = sorted.length;
      let mid = sorted[(n - 1) >> 1];
      if (n % 2 === 0) {
        const lo = sorted[n / 2 - 1], hi = sorted[n / 2];
        mid = Math.abs(hi.v - cur) < Math.abs(lo.v - cur) ? hi : lo;
      }
      out.items.push({ role: c0.role, axle: c0.axle, dir: c0.dir, key: c0.key, title: c0.title, from: c0.from, to: mid.to, tracks: vals.map((x) => ({ track: x.track, to: x.to })) });
    }
    return out;
  }

  function state(summaries, setups, session) {
    if (!session || !session.setup || !session.bestLap) return null;
    const mine = seriesOf(series(summaries, queryOf(session)), session);
    if (!mine) return null;
    const i = mine.runs.findIndex((r) => r.id === session.id), me = mine.runs[i], wx = me.weather;
    const runs = mine.runs.slice(0, i + 1).filter((r) => r === me || comparable(r.weather, wx));
    const n = runs.length, first = runs[0];
    const out = { n, of: RUNS, goal: GOAL_S, runs, first, gained: null, thin: first.lapSpread == null, quick: null };
    if (n === 1) return out;
    const q = quickest(runs);
    out.gained = first.medianLap - q.medianLap;
    out.quick = { run: runs.indexOf(q) + 1, record: q, isThis: q === me, lap: q === me ? null : STA.learning.lapVerdict(q, me) };
    return out;
  }

  STA.plan = { RUNS, GOAL_S, GAP_H, MIN_RUNS, MIN_SERIES, TRACK_ROLES, series, quickest, settled, state };
})(typeof window !== 'undefined' ? window : globalThis);
