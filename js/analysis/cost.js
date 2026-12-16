/* What a handling finding costs in lap time, measured on the driver's own laps.

   The handling analysis says how much of a problem shows (how far the front pushes, how often
   the rear slides). That is not the same as time lost. A low-powered car with no wings is often
   quickest with the rear moving on the way in: the slide is the driver turning the car, and
   "curing" it adds understeer and costs time. So before a finding is ranked, it is tested:

     For every corner the finding covers and every clean lap, take the time through the corner
     and how much of the problem that lap had there. Within a corner (same car, same setup,
     same driver), are the laps with more of it slower?

   Fuel is taken out first, since a lighter car is quicker through every corner and fuel only
   ever goes down over a run. What is left is a correlation over corner × lap points:

     costs    laps with more of it are slower (t ≥ 2)          ranked up a little
     quicker  laps with more of it are faster (t ≤ −2)         not treated as a fault: no cure offered
     flat     no link in 40 or more points                      ranked down
     unknown  too few laps or points to say                     left as it was

   This is evidence from natural lap-to-lap variation, not an experiment: a driver who slides
   more may simply be pushing harder on that lap. It is used to hold back cures, not to prove
   causes, and what a setup change then does to the lap time (learning.js) always outranks it. */
(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});
  const U = STA.util, G = STA.G || 9.81;
  const REAR_ARM = 1.35, OS = -0.10;   // as in handling.js
  // "Quicker with more of it" is the call that can be wrong in a costly way (a driver who pushes harder slides more and
  // is quicker whether or not the slide helps), so it needs a stronger link than "costs" and never removes a cure.
  const QUICKER_T = 2.6;
  const MIN_LAPS = 6, MIN_POINTS = 12; // with 12 points the test needs a strong link (r of about 0.56) to say anything

  function cleanLaps(session) {
    const conds = STA.stint ? STA.stint.conditions(session) : [];
    if (conds.length) return STA.stint.cleanLaps(session, conds).map((c) => ({ idx: c.idx, num: c.num, fuel: c.fuel0, time: c.time }));
    let c = session.laps.filter((l) => l.complete && l.valid && !l.pit && l.time);
    if (!c.length) return [];
    if (STA.traffic) c = STA.traffic.prefer(c).laps; // laps in a tow or following left out when three others remain, as stint.cleanLaps does
    const best = Math.min(...c.map((l) => l.time));
    return c.filter((l) => l.time <= best * 1.03).map((l) => ({ idx: l.idx, num: l.num, fuel: 0, time: l.time }));
  }

  /* One row per corner and lap: time through the corner and each measure of each problem there. */
  function table(session, B) {
    const laps = cleanLaps(session), rows = [];
    if (laps.length < MIN_LAPS || !B || !session.corners || !session.corners.length) return { rows, laps: laps.length };
    const ref = B.slide ? B.slide.rearSlipRef : null, sRef = B.steerRef;
    for (const lp of laps) {
      const g = STA.session.lapGrid(session, session.laps[lp.idx]);
      if (!g.t) continue;
      const haveSlip = !!(ref && g.velX && g.velY && g.yawRate);
      session.corners.forEach((cn, ci) => {
        const a = Math.max(0, cn.a - Math.round(60 / g.step)), b = Math.min(g.n - 1, cn.b + Math.round(80 / g.step));
        const T = g.t[b] - g.t[a];
        if (!(T > 0)) return;
        const st = STA.session.cornerStats(g, cn, ci > 0 ? session.corners[ci - 1].b : null), half = Math.max(Math.round(8 / g.step), Math.round(0.12 * (cn.b - cn.a)));
        const e = { entry: [], mid: [], exit: [] }, sl = { entry: [0, 0], mid: [0, 0], exit: [0, 0] }, lo = { entry: 0, mid: 0, exit: 0 };
        for (let i = cn.a; i <= cn.b; i++) {
          const v = g.speed[i], al = g.latG[i];
          if (!(v > 8) || Math.abs(al) < 0.5 * B.gmax) continue;
          const sg = Math.sign(al), ph = Math.abs(i - st.iMin) <= half ? 'mid' : i < st.iMin ? 'entry' : 'exit';
          const x = ((g.steer[i] - B.K * ((al * G) / (v * v)) - (B.C || 0) * al) * sg) / sRef;
          e[ph].push(x); if (x <= OS) lo[ph]++;
          if (haveSlip) {
            const rear = Math.atan2(REAR_ARM * g.yawRate[i] - g.velY[i], Math.max(1, g.velX[i])) * (180 / Math.PI) * sg, gap = (g.steer[i] - (B.K * g.yawRate[i]) / v) * sg;
            sl[ph][0]++; if ((gap < -0.06 * sRef && rear >= 0.8 * ref) || rear > Math.max(1.8 * ref, ref + 2.5)) sl[ph][1]++;
          }
        }
        const row = { c: ci, name: cn.name, band: cn.band, lap: lp.num, fuel: lp.fuel, T, us: {}, os: {} };
        for (const ph of ['entry', 'mid', 'exit']) {
          row.us[ph] = e[ph].length >= 3 ? U.median(e[ph]) : NaN;
          // the rear: how often it slides where that is measured, else how often the steering shows it
          row.os[ph] = haveSlip ? (sl[ph][0] >= 4 ? sl[ph][1] / sl[ph][0] : NaN) : e[ph].length >= 4 ? lo[ph] / e[ph].length : NaN;
        }
        rows.push(row);
      });
    }
    return { rows, laps: laps.length };
  }

  const corr = (x, y) => { let a = 0, b = 0, c = 0; for (let i = 0; i < x.length; i++) { a += x[i] * y[i]; b += x[i] * x[i]; c += y[i] * y[i]; } return b > 0 && c > 0 ? a / Math.sqrt(b * c) : NaN; };
  // what is left of y once a straight-line effect of z is taken out (both already centred)
  const without = (y, z) => { let a = 0, b = 0; for (let i = 0; i < y.length; i++) { a += y[i] * z[i]; b += z[i] * z[i]; } const k = b > 0 ? a / b : 0; return y.map((v, i) => v - k * z[i]); };

  /* The link between one problem and corner time. pick(row) gives the measure; keep(row) the corners. */
  function link(rows, pick, keep) {
    const by = new Map();
    for (const r of rows) { if (!keep(r)) continue; const x = pick(r); if (x === x) (by.get(r.c) || by.set(r.c, []).get(r.c)).push({ x, T: r.T, f: r.fuel }); }
    const xs = [], ts = [], fs = []; let corners = 0, spread = 0;
    for (const list of by.values()) {
      if (list.length < MIN_LAPS) continue;
      const m = (k) => list.reduce((a, r) => a + r[k], 0) / list.length, mx = m('x'), mT = m('T'), mf = m('f');
      if (!(list.reduce((a, r) => a + (r.x - mx) * (r.x - mx), 0) > 1e-9)) continue; // the same on every lap: nothing to compare
      corners++;
      for (const r of list) { xs.push(r.x - mx); ts.push(r.T - mT); fs.push(r.f - mf); }
      // the third of laps with most of it against the third with least, in this corner
      const srt = list.slice().sort((p, q) => p.x - q.x), k = Math.max(2, Math.floor(list.length / 3));
      spread += srt.slice(-k).reduce((a, r) => a + r.T, 0) / k - srt.slice(0, k).reduce((a, r) => a + r.T, 0) / k;
    }
    const n = xs.length;
    if (n < MIN_POINTS) return { verdict: 'unknown', n, corners };
    const r = corr(without(xs, fs), without(ts, fs));
    if (!(r === r)) return { verdict: 'unknown', n, corners };
    const t = r * Math.sqrt((n - 3) / Math.max(1e-9, 1 - r * r));
    return { r, n, corners, t, spread, verdict: t >= 2 ? 'costs' : t <= -QUICKER_T ? 'quicker' : n >= 40 && Math.abs(r) < 0.12 ? 'flat' : 'unknown' };
  }

  const TEXT = {
    costs: (c) => 'Costs time: laps with more of it are slower through ' + (c.corners === 1 ? 'this corner' : 'these corners') + (c.spread >= 0.03 ? ' (about ' + c.spread.toFixed(2) + ' s a lap between your laps with most and least of it)' : '') + '.',
    quicker: () => 'Not shown to cost time: your laps with more of it are quicker through these corners. That can be the car being turned on its limit, or only the laps where you pushed harder. Its cures are ranked last: use one if it makes the car hard to drive.',
    flat: () => 'No link to lap time in these laps: laps with more of it are no slower here. Ranked down.',
  };

  const weightOf = (f) => (f.weight != null && !f.felt && !f.agreed ? f.weight : f.severity || 0);

  /* Tests each balance finding and re-ranks it. Returns the analysis. */
  function apply(session, an) {
    if (!an || !an.balance || !an.findings) return an;
    const tb = table(session, an.balance);
    an.costLaps = tb.laps;
    if (!tb.rows.length) return an;
    for (const f of an.findings) {
      if ((f.kind !== 'understeer' && f.kind !== 'oversteer') || !f.phase || f.felt || f.cost) continue;
      const names = f.corners && f.corners.length ? new Set(f.corners) : null;
      const keep = (r) => (names ? names.has(r.name) : !f.band || f.band === 'all' || r.band === f.band);
      const c = link(tb.rows, (r) => (f.kind === 'understeer' ? r.us[f.phase] : r.os[f.phase]), keep);
      f.cost = c;
      if (!TEXT[c.verdict]) continue;
      f.costText = TEXT[c.verdict](c);
      // The ranking weight is kept apart from the severity: severity is what was measured, and it is what
      // later runs are compared with ("has it shrunk?"). Folding the verdict into it would read as the car changing.
      f.costK = c.verdict === 'costs' ? 1.2 : c.verdict === 'flat' ? 0.6 : 0.3;
      f.weight = +U.clamp(f.severity * f.costK, 0, 1).toFixed(3);
    }
    an.findings.sort((a, b) => weightOf(b) - weightOf(a));
    return an;
  }

  STA.cost = { table, link, apply, cleanLaps, weightOf, MIN_LAPS, MIN_POINTS, QUICKER_T };
})(typeof window !== 'undefined' ? window : globalThis);
