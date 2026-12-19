/* The three-run plan: the part of "the setup reaches its end within three runs, the stopwatch deciding" that the
   owner's recordings support.

     run 1  the package: settings this car ended up moving the same way on every one of three or more earlier
            visits, set before the next run (settled). A setting moved in any run of this visit drops out of it.
            Measured on the owner's FF1600: 8 of 8 directions right at the next track; with two earlier visits one
            was wrong, so three is the minimum. Brakes, wings, gearing, tyre pressures and driver aids are set for
            the track or from the seat, and are never carried.
     run 2 on  the quickest run of the visit so far, and how far this run is from it against the scatter between
            two runs (quick). A fact, not an instruction: a list of settings to put back was built and taken out,
            because on the owner's runs such lists pointed toward where the visit ended 92 times and away 68, and 10
            of 22 left out a changed setting the app cannot read.

   Nothing here reads telemetry: only the library records (state.summaries) and setups (state.setups). The
   balance reading does not size or correct a change: on the owner's 109 runs its prediction of which way the
   balance would move between two runs did not beat a coin (r = -0.035 over 264 readings). */
(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});

  const RUNS = 3, GOAL_S = 3.0, GAP_H = 3, MIN_RUNS = 3, MIN_SERIES = 3;
  /* Set for the track or from the seat: never carried from one track to the next. */
  const TRACK_ROLES = new Set(['brakeBias', 'brakePressure', 'brakeDuct', 'rearWing', 'frontAero', 'rearAeroPart', 'frontAeroPart', 'aeroTrim', 'gear', 'finalDrive', 'pressure', 'tc', 'abs', 'engineBraking']);

  const at = (r) => r.recordedAt || 0;
  const keyOf = (c) => c.role + '|' + (c.axle || '');
  const numOf = (raw) => STA.setup.parseNum(raw).num;
  const comparable = (a, b) => (STA.weather ? STA.weather.comparable(a, b) : true);

  /* The runs of one car, grouped by track and split where two runs at a track are more than GAP_H hours apart. */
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

  /* The quickest run: the lowest typical lap. Every run counts, so what the page says is quickest is the lowest
     figure on it; a run with fewer than three laps near its best (no lapSpread) is flagged where it is shown. Preferring
     the fuller runs was tried and made the page contradict itself on 5 of the owner's runs, and it gave the same
     package on all six Formula Ford visits. */
  function quickest(runs) {
    return runs.reduce((a, b) => (b.medianLap < a.medianLap ? b : a));
  }

  const queryOf = (session) => ({ sim: session.meta.sim, car: session.meta.car });
  const seriesOf = (all, session) => all.find((s) => s.runs.some((r) => r.id === session.id)) || null;

  /* The package: what this car's own quickest runs at three or more earlier tracks all agree on. */
  function settled(summaries, setups, session) {
    const out = { tracks: 0, need: MIN_SERIES, items: [] };
    if (!session || !session.setup) return out;
    const byId = new Map((setups || []).map((s) => [s.id, s]));
    const all = series(summaries, queryOf(session)), mine = seriesOf(all, session);
    if (!mine) return out; // this run's record is not in the library yet: its own visit cannot be told from the others
    const start = at(mine.runs[0]), wx = session.meta.weather;
    const earlier = all.filter((s) => s.runs.length >= MIN_RUNS && at(s.runs[s.runs.length - 1]) < start)
      .map((s) => ({ track: s.track, best: quickest(s.runs) }))
      .filter((e) => byId.has(e.best.setupId) && comparable(e.best.weather, wx));
    out.tracks = earlier.length;
    if (earlier.length < MIN_SERIES) return out;
    // The package is the opening move at a track: a setting the driver has moved in any run of this visit is no
    // longer in it, because what was chosen (or tried and put back) at this track stands. On the owner's FF1600,
    // judged against where each visit ended: with this rule 26 right and none wrong over every run; without it the
    // package pulled 9 settings the wrong way on later runs and 25 away from the value the quickest run had.
    const first = byId.get(mine.runs[0].setupId), upTo = mine.runs.slice(1, mine.runs.findIndex((r) => r.id === session.id) + 1);
    const moved = new Set();
    if (first) for (const r of upTo) for (const c of STA.learning.changesBetween(first, r.id === session.id ? session.setup : byId.get(r.setupId) || null)) moved.add(keyOf(c));
    const per = earlier.map((e) => new Map(STA.learning.changesBetween(session.setup, byId.get(e.best.setupId)).map((c) => [keyOf(c), c])));
    // Every item is in the first list, so its order (the order of the settings in the setup) is the order shown.
    for (const [k, c0] of per[0]) {
      if (TRACK_ROLES.has(c0.role) || moved.has(k)) continue;
      const list = per.map((m) => m.get(k));
      if (list.some((c) => !c || c.dir !== c0.dir)) continue;
      const vals = list.map((c, j) => ({ v: numOf(c.to), to: c.to, track: earlier[j].track }));
      const cur = numOf(c0.from);
      if (cur == null || vals.some((x) => x.v == null)) continue; // no number to take the middle of, or to start from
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

  /* Where this run stands in the plan: its number in the visit, what has been gained on the typical lap since run 1
     (to the quickest run so far, the run `quick` names), and from run 2 the quickest run and this run against it.
     quick.lap is learning.lapVerdict(quickest, this run): fuel taken out, and a floor from the scatter of both runs. */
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
