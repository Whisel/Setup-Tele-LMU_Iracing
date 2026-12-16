/* Gearing: is the car geared for this track?

   The accepted rule (and the owner's): gear the car so top gear is near the top of the rev range
   at the fastest point of the lap. A track with no long straight wants shorter gearing, because
   the engine then spends the whole lap nearer peak power; a track with a long straight wants
   longer gearing, so the car is not on the limiter before the braking point.

   From revs, gear, speed and throttle on the analysed laps:
     fastest point   where the speed peaks: which gear the car is in there, and how high the revs
                     got in that gear against the shift point
     gearUnused      the highest gear the car has is never selected, and the
                     gear below it is not run out of revs                       -> shorten
     gearLong        top gear is still below the power band there               -> shorten
     limiter         out of revs in the car's highest gear                      -> lengthen
     gearBog         revs fall far below the power band out of slow corners     -> shorter low gears, or a lower gear

   The shift point is the driver's own: the revs at which they change up in the lower gears on these
   laps. (The sim's figures are not it: iRacing's shift light comes on early, and Le Mans Ultimate's
   "maximum revs" can sit far above where the engine is ever used.) Where peak power really sits
   differs by engine, so the thresholds are wide.

   Whether anything can be changed depends on the car: some have a final drive, some single ratios,
   some a choice of gear stacks, some nothing. When the setup in the recording has none of these the
   gearing is reported (out.fixed) but raises no finding, since there is nothing to act on. */
(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});
  const U = STA.util;

  const LONG = 0.90;   // top gear under 90% of the driver's shift point at the fastest point: geared too long
  const BOG = 0.55;    // under 55% of the driver's shift point at full throttle out of a slow corner
  const OVER = 1.02;   // top gear held 2% past where the driver changes up in the gears below: nothing left to take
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
      // The fastest point of this lap: where the speed peaks. The gear the car is in there, and the highest revs
      // it reached in that gear over the second before. (Not "the end of the longest full-throttle run": a slow
      // gear change, as with an H-pattern box, splits the run and hides the last gear.)
      let iMax = 0; for (let i = 1; i < g.n; i++) if (g.speed[i] > g.speed[iMax]) iMax = i;
      let iG = iMax; while (iG > 0 && !(g.gear[iG] >= 1)) iG--;
      if (g.gear[iG] >= 1) {
        let rpm = 0;
        for (let i = iG; i >= 0 && g.t[iG] - g.t[i] <= 1 && g.gear[i] === g.gear[iG]; i--) if (g.rpm[i] > rpm) rpm = g.rpm[i];
        ends.push({ gear: g.gear[iG], rpm, v: g.speed[iMax] });
      }
      // out of slow corners: revs at the first moment of full throttle after the slowest point
      for (const c of session.corners || []) {
        if (c.band !== 'low') continue;
        let iMin = c.a; for (let i = c.a; i <= c.b; i++) if (g.speed[i] < g.speed[iMin]) iMin = i;
        for (let i = iMin; i <= Math.min(g.n - 1, c.b + Math.round(60 / g.step)); i++) if (th[i] > 0.9) { if (g.gear[i] >= 1) bogs.push({ rpm: g.rpm[i], gear: g.gear[i], name: c.name }); break; }
      }
    }
    const table = Array.from(per.values()).sort((a, b) => a.gear - b.gear).map((e) => ({ gear: e.gear, share: tot ? e.time / tot : 0, wot: e.wot,
      rpmLo: e.rpm.length >= 5 ? U.percentile(e.rpm, 0.05) : null, rpmHi: e.rpm.length >= 5 ? U.percentile(e.rpm, 0.98) : null, vmax: e.vmax }));
    // Where the driver changes up: the top of the revs used at full throttle in the gears below top.
    const ups = table.filter((t) => t.gear < top && t.rpmHi != null && t.wot >= 1).map((t) => t.rpmHi);
    const shift = ups.length ? Math.min(max, U.median(ups)) : session.meta.shiftRpm && session.meta.shiftRpm > 0.6 * max && session.meta.shiftRpm <= max ? session.meta.shiftRpm : 0.95 * max;
    // Out of revs in top gear: at the limiter, or beyond where the driver would have changed up if there were a gear to take.
    const limRpm = Math.min(0.985 * max, OVER * shift);
    for (const g of grids) { const th = g.throttleRaw || g.throttle; for (let i = 1; i < g.n; i++) { const dt = g.t[i] - g.t[i - 1]; if (dt > 0 && g.gear[i] === top && th[i] > 0.95 && g.rpm[i] > limRpm) lim += dt; } }
    const SU = STA.setup, setup = session.setup;
    const fixed = !!(setup && SU && !SU.byRole(setup, 'finalDrive').length && !SU.byRole(setup, 'gear').length);
    const out = { topGear: top, gears, maxRpm: max, shiftRpm: shift, limiterShare: tot ? lim / tot : 0, table, findings, fixed };
    const conf = confidence || 'medium';

    if (ends.length) {
      const gearAt = U.median(ends.map((e) => e.gear)), rpmAt = U.median(ends.map((e) => e.rpm)), vAt = U.median(ends.map((e) => e.v));
      out.fastest = { gear: Math.round(gearAt), rpm: rpmAt, speed: vAt, reach: rpmAt / shift };
      /* Too long means top gear never gets into the power band. Where that starts is taken as the lower of 90% of
         the driver's change-up revs and, in iRacing, just under the revs at which the sim's shift lights say to change.
         The second matters on an engine revved well past its power peak between widely spaced gears: the FF1600 is
         changed up at about 7000 rpm, its lights say 6000, and top gear at 6000 at the end of the straight is in the
         band (the owner tried the short stack at Tsukuba from there and went back). */
      const sim = session.meta.shiftRpm, band = Math.min(LONG * shift, sim && sim > 0.6 * max && sim <= max ? 0.97 * sim : Infinity);
      out.band = band;
      const where = 'At the fastest point of the lap (' + kmh(vAt) + ' km/h) the car is in gear ' + out.fastest.gear + ' at ' + Math.round(rpmAt) + ' rpm';
      // A gear that is never selected while the one below it is run out of revs is the driver not taking it, not long gearing.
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
    // "Too short" needs there to be no gear left: out of revs below the car's highest gear is a missed change.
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
    // Nothing in the setup changes the gearing: keep the numbers, raise nothing.
    if (fixed) { out.wouldFind = findings.map((f) => f.title); findings.length = 0; }
    return out;
  }

  STA.gearing = { analyse, LONG, BOG, OVER };
})(typeof window !== 'undefined' ? window : globalThis);
