(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});
  const U = STA.util;

  const LONG = 0.90;
  const BOG = 0.55;
  const OVER = 1.02;
  const pc = (x) => Math.round(x * 100) + '%';
  const kmh = (v) => Math.round(v * 3.6);

  function analyse(session, grids, lapWord, confidence) {
    const max = session.meta.maxRpm;
    if (!max || !grids.length || !grids[0].rpm || !grids[0].gear || !grids[0].t) return null;
    let top = 0; for (const g of grids) { const m = U.minMax(g.gear)[1]; if (m > top) top = m; }
    const gears = Math.max(top, session.meta.gears || 0);
    const findings = [], per = new Map();
    let lim = 0, tot = 0;
    const ends = [], bogs = [];
    for (const g of grids) {
      const th = g.throttleRaw || g.throttle;
      for (let i = 1; i < g.n; i++) {
        const dt = g.t[i] - g.t[i - 1]; if (!(dt > 0)) continue; tot += dt;
        const gr = g.gear[i]; if (!(gr >= 1)) continue;
        const e = per.get(gr) || per.set(gr, { gear: gr, time: 0, wot: 0, rpm: [], vmax: 0 }).get(gr);
        e.time += dt;
        if (th[i] > 0.95) { e.wot += dt; e.rpm.push(g.rpm[i]); if (g.speed[i] > e.vmax) e.vmax = g.speed[i]; }
      }
      let iMax = 0; for (let i = 1; i < g.n; i++) if (g.speed[i] > g.speed[iMax]) iMax = i;
      let iG = iMax; while (iG > 0 && !(g.gear[iG] >= 1)) iG--;
      if (g.gear[iG] >= 1) {
        let rpm = 0;
        for (let i = iG; i >= 0 && g.t[iG] - g.t[i] <= 1 && g.gear[i] === g.gear[iG]; i--) if (g.rpm[i] > rpm) rpm = g.rpm[i];
        ends.push({ gear: g.gear[iG], rpm, v: g.speed[iMax] });
      }
      for (const c of session.corners || []) {
        if (c.band !== 'low') continue;
        let iMin = c.a; for (let i = c.a; i <= c.b; i++) if (g.speed[i] < g.speed[iMin]) iMin = i;
        for (let i = iMin; i <= Math.min(g.n - 1, c.b + Math.round(60 / g.step)); i++) if (th[i] > 0.9) { if (g.gear[i] >= 1) bogs.push({ rpm: g.rpm[i], gear: g.gear[i], name: c.name }); break; }
      }
    }
    const table = Array.from(per.values()).sort((a, b) => a.gear - b.gear).map((e) => ({ gear: e.gear, share: tot ? e.time / tot : 0, wot: e.wot,
      rpmLo: e.rpm.length >= 5 ? U.percentile(e.rpm, 0.05) : null, rpmHi: e.rpm.length >= 5 ? U.percentile(e.rpm, 0.98) : null, vmax: e.vmax }));
    const ups = table.filter((t) => t.gear < top && t.rpmHi != null && t.wot >= 1).map((t) => t.rpmHi);
    const shift = ups.length ? Math.min(max, U.median(ups)) : session.meta.shiftRpm && session.meta.shiftRpm > 0.6 * max && session.meta.shiftRpm <= max ? session.meta.shiftRpm : 0.95 * max;
    const limRpm = Math.min(0.985 * max, OVER * shift);
    for (const g of grids) { const th = g.throttleRaw || g.throttle; for (let i = 1; i < g.n; i++) { const dt = g.t[i] - g.t[i - 1]; if (dt > 0 && g.gear[i] === top && th[i] > 0.95 && g.rpm[i] > limRpm) lim += dt; } }
    const SU = STA.setup, setup = session.setup;
    const fixed = !!(setup && SU && !SU.byRole(setup, 'finalDrive').length && !SU.byRole(setup, 'gear').length);
    const out = { topGear: top, gears, maxRpm: max, shiftRpm: shift, limiterShare: tot ? lim / tot : 0, table, findings, fixed };
    const conf = confidence || 'medium';

    if (ends.length) {
      const gearAt = U.median(ends.map((e) => e.gear)), rpmAt = U.median(ends.map((e) => e.rpm)), vAt = U.median(ends.map((e) => e.v));
      out.fastest = { gear: Math.round(gearAt), rpm: rpmAt, speed: vAt, reach: rpmAt / shift };
      const sim = session.meta.shiftRpm, band = Math.min(LONG * shift, sim && sim > 0.6 * max && sim <= max ? 0.97 * sim : Infinity);
      out.band = band;
      const where = 'At the fastest point of the lap (' + kmh(vAt) + ' km/h) the car is in gear ' + out.fastest.gear + ' at ' + Math.round(rpmAt) + ' rpm';
      if (gears > top && top >= 1 && out.limiterShare < 0.005) {
        out.verdict = 'unused';
        findings.push({ id: 'gear-unused', kind: 'gearLong', area: 'Gearing', title: 'Geared too long for this track: gear ' + gears + ' is never used',
          detail: where + '. The car has ' + gears + ' gears.', evidence: 'RPM, gear and speed, ' + lapWord + '.', severity: 0.5, confidence: conf });
      } else if (gears <= top && out.fastest.gear === top && rpmAt < band && out.limiterShare < 0.005) {
        out.verdict = 'long';
        findings.push({ id: 'gear-long', kind: 'gearLong', area: 'Gearing', title: 'Geared too long for this track',
          detail: where + ', ' + pc(out.fastest.reach) + ' of the shift point (' + Math.round(shift) + ' rpm) and under ' + Math.round(band) + ' rpm, where the power band is taken to start. Top gear never gets into it, so the engine is short of peak power all the way down the straight.',
          evidence: 'RPM, gear and speed, ' + lapWord + '. In a tow the car would go faster and rev higher: leave a little in hand for races.', severity: +U.clamp(0.25 + (band - rpmAt) / shift * 2.5, 0.25, 0.6).toFixed(3), confidence: conf });
      }
    }
    if (out.limiterShare > 0.015 && gears <= top) out.verdict = 'short';
    if (!out.verdict) out.verdict = out.limiterShare > 0.015 ? 'missed' : out.fastest ? 'ok' : null;
    if (out.verdict === 'short') findings.push({ id: 'limiter', kind: 'limiter', area: 'Gearing', title: 'Geared too short for this track: out of revs in top gear',
      detail: 'Above ' + Math.round(limRpm) + ' rpm in gear ' + top + ' at full throttle for ' + (out.limiterShare * 100).toFixed(1) + '% of the lap, with no gear left to take.', evidence: 'RPM and gear, ' + lapWord + '.', severity: 0.5, confidence: conf });
    if (bogs.length >= 4) {
      const ratio = U.median(bogs.map((b) => b.rpm)) / shift, gear = Math.round(U.median(bogs.map((b) => b.gear)));
      out.slowExit = { ratio, gear };
      if (ratio < BOG && gear >= 2) findings.push({ id: 'gear-bog', kind: 'gearBog', area: 'Gearing', title: 'Revs drop out of the power band leaving slow corners',
        detail: 'Full throttle is reached at ' + pc(ratio) + ' of your change-up revs in gear ' + gear + ' out of the slow corners (' + Array.from(new Set(bogs.map((b) => b.name))).slice(0, 4).join(', ') + ').',
        evidence: 'RPM and gear at the first full throttle after the slowest point, ' + lapWord + '. If gear ' + (gear - 1) + ' would not spin the wheels there, using it is the quickest test.', severity: 0.3, confidence: 'low' });
    }
    if (fixed) { out.wouldFind = findings.map((f) => f.title); findings.length = 0; }
    return out;
  }

  STA.gearing = { analyse, LONG, BOG, OVER };
})(typeof window !== 'undefined' ? window : globalThis);
