/* Fuel and tyre wear: how the car changes over a run, and which laps the setup advice is for.

   What the recordings hold (checked on real files):
     fuel       both sims, every sample.
     tyre wear  Le Mans Ultimate: every sample, per tyre (share of tread left).
                iRacing: only when the car stops in the pits or is reset, so it gives wear per run,
                not per lap.

   Within one run fuel burns off while the tyres wear, so the two always change together. One
   recording cannot say how much of a change comes from each; it can say how the car differs
   between the start of the run (full tank, fresher tyres) and the end (light tank, older tyres),
   and which axle's tyres wear faster. The comparison below is that, and says so. Where runs start
   on different fuel loads or tyre ages, the two groups are labelled by what actually differs.

   The goal decides which laps the setup advice is drawn from:
     race        clean laps across the whole run, and a change must not make either end of the run
                 worse (the advisor's side-effect check is given both).
     qualifying  the fastest laps, as before. Problems that only show on a full tank are marked and
                 ranked down. */
(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});
  const U = STA.util;
  const H = () => STA.handling;

  const PH = ['entry', 'mid', 'exit'], BD = ['low', 'medium', 'high'];
  const PH_TEXT = { entry: 'on corner entry', mid: 'mid-corner', exit: 'on corner exit' };
  const BD_TEXT = { low: 'slow corners', medium: 'medium corners', high: 'fast corners' };
  const cap = (t) => String(t).replace(/^./, (x) => x.toUpperCase());
  const pct = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(Math.round(v * 100)) + '%';

  /* The samples at which fresh tyres went on: the tread left goes up. LMU shows it in the live
     channel; iRacing in the readings it takes in the pits. Returns null when the recording cannot
     tell (no wear data, or iRacing with no reading after the first). */
  function tyreChanges(session) {
    const ch = session.ch, out = [];
    if (ch.tyreWear) {
      const scale = ch.tyreWear[0][0] > 1.5 ? 1 : 100, step = Math.max(1, Math.round((session.hz || 60) / 2));
      for (let i = step; i < ch.tyreWear[0].length; i += step) {
        if ([0, 1, 2, 3].some((w) => (ch.tyreWear[w][i] - ch.tyreWear[w][i - step]) * scale > 0.2)) out.push(i);
      }
      return out;
    }
    const rd = session.wearReadings || [];
    if (rd.length < 2) return null;
    for (let k = 1; k < rd.length; k++) if ([0, 1, 2, 3].some((w) => rd[k].left[w] > rd[k - 1].left[w] + 0.002)) out.push(rd[k].i);
    return out;
  }

  /* Every complete lap with its fuel and tyre state. A run starts when the car leaves the pits,
     is reset, or the fuel goes up. `age` is how many laps the tyres have done: it restarts when
     fresh tyres go on, which a pass through the pit lane does not always mean. Where the recording
     cannot tell when tyres were changed, each run is taken to start on fresh ones. */
  function conditions(session) {
    const ch = session.ch, hz = session.hz || 60;
    if (!ch.fuel) return [];
    const out = [], changes = tyreChanges(session);
    let run = 0, runLap = 0, age = 0, prev = null, nextChange = 0;
    for (const l of session.laps) {
      const f0 = ch.fuel[l.i0], f1 = ch.fuel[Math.max(l.i0, l.i1 - 1)];
      const startsInPit = ch.onPit && ch.onPit[Math.min(l.i1 - 1, l.i0 + hz)] > 0.5;
      // a reset counts for the lap it lands in (or the next, when it comes more than 2 s in), once
      const reset = prev && session.breaks && session.breaks.some((b) => b > prev.i0 + 2 * hz && b <= l.i0 + 2 * hz);
      const refuel = prev && f0 > prev.fuel1 + 0.5;
      const newRun = !prev || startsInPit || reset || refuel || prev.pit;
      if (newRun) { run++; runLap = 0; }
      runLap++;
      if (changes) { let fresh = false; while (nextChange < changes.length && changes[nextChange] <= l.i0 + 2 * hz) { fresh = true; nextChange++; } if (fresh || !prev) age = 0; }
      else if (newRun) age = 0;
      age++;
      const wear = ch.tyreWear ? ch.tyreWear.map((a) => a[Math.max(l.i0, l.i1 - 1)]) : null;
      const rec = { idx: l.idx, num: l.num, run, runLap, age, fuel0: f0, fuel1: f1, used: f0 - f1, complete: l.complete, valid: l.valid, pit: l.pit, time: l.time, wear };
      out.push(rec); prev = Object.assign({}, l, { fuel1: f1 });
    }
    return out.filter((r) => r.complete);
  }

  /* Tyre wear per lap, per tyre, in percentage points of tread. LMU: from the live channel over
     the clean laps. iRacing: from the pit readings either side of a run. */
  function wearRates(session, conds) {
    const ch = session.ch;
    if (ch.tyreWear) {
      const clean = conds.filter((c) => c.valid && !c.pit && c.wear);
      if (clean.length < 2) return null;
      const scale = ch.tyreWear[0][0] > 1.5 ? 1 : 100; // LMU gives percent; guard for a 0–1 scale
      // The middle lap's wear, each lap measured from its own start to its own end, so a lap that does
      // not count or a tyre change between two clean laps cannot stretch the figure.
      const per = [0, 1, 2, 3].map((w) => U.median(clean.map((c) => { const l = session.laps[c.idx]; return (ch.tyreWear[w][l.i0] - ch.tyreWear[w][Math.max(l.i0, l.i1 - 1)]) * scale; })));
      return { per, laps: clean.length, source: 'live' };
    }
    const rd = session.wearReadings || [];
    if (rd.length < 2) return null;
    // the longest stretch of driving between two readings
    let best = null;
    for (let k = 1; k < rd.length; k++) {
      const a = rd[k - 1], b = rd[k];
      const laps = conds.filter((c) => { const l = session.laps[c.idx]; return l.i0 >= a.i && l.i1 <= b.i + (session.hz || 60) * 2; }).length;
      const used = [0, 1, 2, 3].map((w) => (a.left[w] - b.left[w]) * 100);
      if (laps >= 3 && used.every((x) => x >= 0) && (!best || laps > best.laps)) best = { per: used.map((x) => x / laps), laps, source: 'pit', afterLap: session.laps.filter((l) => l.i0 < b.i).pop().num };
    }
    return best;
  }

  /* The clean laps of the session: timed, not in the pit lane, within 3% of the best. */
  function cleanLaps(session, conds) {
    let c = conds.filter((x) => x.valid && !x.pit && x.time);
    if (!c.length) return [];
    // Laps in a tow or following are left out when at least three others remain (traffic.js); the best is then the best of those kept.
    if (STA.traffic) { const keep = new Set(STA.traffic.prefer(c.map((x) => session.laps[x.idx])).laps.map((l) => l.idx)); c = c.filter((x) => keep.has(x.idx)); }
    const best = Math.min(...c.map((x) => x.time));
    return c.filter((x) => x.time <= best * 1.03);
  }

  /* Up to `max` laps spread evenly through the list, so a long run is covered from start to end. */
  function spread(list, max) {
    if (list.length <= max) return list.slice();
    if (max < 2) return max === 1 ? [list[0]] : [];
    const out = [];
    for (let k = 0; k < max; k++) out.push(list[Math.round((k * (list.length - 1)) / (max - 1))]);
    return Array.from(new Set(out));
  }

  /* Start of the run against the end of it. Returns null when the recording cannot show it. */
  function compare(session) {
    const conds = conditions(session);
    const clean = cleanLaps(session, conds);
    const fuels = clean.map((c) => c.fuel0);
    const out = { conds, clean, wear: wearRates(session, conds), fuelPerLap: clean.length ? U.median(clean.map((c) => c.used)) : null, enough: false };
    const setFuel = session.setup ? (STA.setup.byRole(session.setup, 'fuel')[0] || null) : null;
    // litres only: "4.0 gal" must not be read as 4 litres
    if (setFuel && /(^|[\d\s])(l|litres?|liters?)$/i.test(String(setFuel.raw || '').trim()) && out.fuelPerLap > 0) out.setupFuel = { litres: setFuel.num, laps: setFuel.num / out.fuelPerLap };
    if (clean.length < 6) { out.why = 'This recording has ' + clean.length + (clean.length === 1 ? ' clean lap' : ' clean laps') + '; comparing the start of a run with the end needs at least six clean laps. Drive a longer run, then load it.'; return out; }
    const hi = Math.max(...fuels), lo = Math.min(...fuels);
    if (hi - lo < Math.max(3, 0.25 * hi)) { out.why = 'The fuel load hardly changes over the clean laps (' + lo.toFixed(1) + ' to ' + hi.toFixed(1) + ' L), so there is no start and end of a run to compare.'; return out; }
    const byFuel = clean.slice().sort((a, b) => b.fuel0 - a.fuel0);
    const k = byFuel.length >= 9 ? Math.round(byFuel.length / 3) : Math.floor(byFuel.length / 2);
    const start = byFuel.slice(0, k), end = byFuel.slice(byFuel.length - k);
    const mean = (a, f) => a.reduce((s, x) => s + f(x), 0) / a.length;
    out.enough = true;
    out.groups = [start, end].map((g) => ({ laps: g.map((c) => c.idx), nums: g.map((c) => c.num).sort((a, b) => a - b), fuel: mean(g, (c) => c.fuel0), age: mean(g, (c) => c.age), time: mean(g, (c) => c.time),
      wear: g[0].wear ? [0, 1, 2, 3].map((w) => mean(g, (c) => c.wear[w])) : null }));
    const [S, E] = out.groups;
    // Did the tyres age between the two groups too? Then both changed together.
    out.together = E.age - S.age >= 2;
    out.labels = out.together ? ['Start of the run', 'End of the run'] : ['Full tank', 'Light tank'];
    out.what = out.together ? 'fuel burning off and tyres wearing together' : 'fuel load (the tyres are about the same age in both)';
    const anS = H().analyse(session, S.laps), anE = H().analyse(session, E.laps);
    out.an = [anS, anE];
    out.shifts = [];
    if (anS.balance && anE.balance) {
      const mS = anS.balance.matrix, mE = anE.balance.matrix;
      for (const ph of PH) for (const b of BD) {
        const a = mS[ph][b], c = mE[ph][b];
        if (!a || !c || a.idx == null || c.idx == null || a.n < 25 || c.n < 25) continue;
        if (Math.abs(c.idx - a.idx) >= 0.12) out.shifts.push({ ph, b, from: a.idx, to: c.idx, d: c.idx - a.idx });
      }
      out.grip = { from: anS.balance.gmax, to: anE.balance.gmax };
      const sS = anS.balance.slide, sE = anE.balance.slide;
      if (sS && sE) out.slides = PH.map((ph) => ({ ph, from: sS.by[ph], to: sE.by[ph] })).filter((x) => x.from != null && x.to != null && Math.abs(x.to - x.from) >= 0.03 && Math.max(x.to, x.from) >= 1.5 * Math.max(0.01, Math.min(x.to, x.from)));
    }
    // the height the car is under for 0.5% of the lap in each group, not the single lowest sample
    if (anS.ride && anE.ride) out.ride = { front: [anS.ride.frontLowMm, anE.ride.frontLowMm], rear: [anS.ride.rearLowMm, anE.ride.rearLowMm] };
    out.text = describe(out);
    return out;
  }

  /* Plain sentences for each change, and what it suggests doing about it. */
  function describe(c) {
    const lines = [], [L0, L1] = c.labels, both = c.together;
    const fr = c.wear ? { front: (c.wear.per[0] + c.wear.per[1]) / 2, rear: (c.wear.per[2] + c.wear.per[3]) / 2 } : null;
    const faster = fr && fr.front > 0 && fr.rear > 0 ? (fr.rear >= 1.2 * fr.front ? 'rear' : fr.front >= 1.2 * fr.rear ? 'front' : null) : null;
    for (const s of c.shifts.slice().sort((a, b) => Math.abs(b.d) - Math.abs(a.d))) {
      const where = PH_TEXT[s.ph] + ' in ' + BD_TEXT[s.b];
      const looser = s.d < 0;
      let why = '';
      if (both && looser && faster === 'rear') why = ' The rear tyres wear faster than the fronts, which fits a rear that gives up as the run goes on.';
      else if (both && !looser && faster === 'front') why = ' The front tyres wear faster than the rears, which fits a front that gives up as the run goes on.';
      else if (both && looser) why = ' With fuel and tyres changing together, this recording cannot say which caused it.';
      lines.push({ kind: 'balance', ph: s.ph, b: s.b, d: s.d,
        text: cap(where) + ': ' + pct(s.from) + ' at the ' + (both ? 'start' : 'full tank') + ', ' + pct(s.to) + ' at the ' + (both ? 'end' : 'light tank') + ' (positive is understeer).'
          + (looser ? ' The car gets looser.' : ' The car pushes more.') + why });
    }
    for (const s of c.slides || []) lines.push({ kind: 'slides', ph: s.ph, text: 'The rear slides ' + Math.round(s.from * 100) + '% of the time ' + PH_TEXT[s.ph] + ' at the ' + (both ? 'start' : 'full tank') + ', ' + Math.round(s.to * 100) + '% at the ' + (both ? 'end' : 'light tank') + '.' });
    if (c.grip && Math.abs(c.grip.to - c.grip.from) / c.grip.from >= 0.03) lines.push({ kind: 'grip', text: 'Peak cornering grip goes from ' + c.grip.from.toFixed(2) + ' g to ' + c.grip.to.toFixed(2) + ' g.' + (c.grip.to < c.grip.from && both ? ' The tyres are going off.' : '') });
    if (c.ride) {
      for (const [axle, k] of [['front', 'front'], ['rear', 'rear']]) {
        const [a, b] = c.ride[k];
        if (U.isNum(a) && U.isNum(b) && b - a >= 3) lines.push({ kind: 'ride', axle, text: 'In its lowest moments the ' + axle + ' rides ' + (b - a).toFixed(0) + ' mm lower on the full-tank laps (' + a.toFixed(0) + ' against ' + b.toFixed(0) + ' mm on the ride-height channel, the height it is under for 0.5% of the lap).' });
      }
    }
    const [S, E] = c.groups;
    lines.push({ kind: 'pace', text: L0 + ' (laps ' + S.nums.join(', ') + ', about ' + S.fuel.toFixed(0) + ' L): average ' + U.fmtLap(S.time) + '. ' + L1 + ' (laps ' + E.nums.join(', ') + ', about ' + E.fuel.toFixed(0) + ' L): ' + U.fmtLap(E.time) + '.' });
    return lines;
  }

  /* Race when the recording holds a proper run (eight clean laps and a quarter of the fuel used), else qualifying. */
  function goalDefault(c) { return c && c.enough && c.clean.length >= 8 ? 'race' : 'qualifying'; }

  /* The laps the advice is drawn from for a goal. */
  function lapsFor(session, c, goal) {
    if (goal === 'race' && c && c.enough) return spread(c.clean.slice().sort((a, b) => a.num - b.num), 12).map((x) => x.idx);
    return null; // handling.analyse picks the fastest laps
  }

  /* Mark each finding with where in the run it shows, add the ones that only show at one end, and
     give the advisor both ends of the run to check side effects against (race). */
  function apply(an, c, goal) {
    an.goal = goal;
    if (!c || !c.enough) return an;
    const [S, E] = c.an, [L0, L1] = c.labels;
    const has = (x, id) => x.findings.some((f) => f.id === id);
    const tracked = (f) => f.kind === 'understeer' || f.kind === 'oversteer' || f.kind === 'bottoming' || f.kind === 'wheelspin' || f.kind === 'traction';
    /* A finding is tied to one end of the run only when what it measures really differs between the
       ends. Crossing its threshold at one end by a hair (0.42% of the lap against 0.40%) is not that. */
    const differ = (f) => {
      if (f.kind === 'bottoming') {
        const k = f.axle + 'LowShare', a = S.ride ? S.ride[k] : null, b = E.ride ? E.ride[k] : null;
        return a == null || b == null ? true : Math.abs(a - b) >= 0.003 && Math.max(a, b) >= 1.5 * Math.min(a, b);
      }
      if ((f.kind === 'understeer' || f.kind === 'oversteer') && S.balance && E.balance && f.phase && S.balance.matrix[f.phase]) {
        const band = f.band || 'all', a = S.balance.matrix[f.phase][band], b = E.balance.matrix[f.phase][band];
        const gap = a && b && a.idx != null && b.idx != null ? Math.abs(a.idx - b.idx) : null;
        const sa = S.balance.slide && S.balance.slide.cells[f.phase + '|' + band], sb = E.balance.slide && E.balance.slide.cells[f.phase + '|' + band];
        if (f.kind === 'oversteer' && sa && sb) return Math.abs(sa.share - sb.share) >= 0.03 || (gap != null && gap >= 0.08);
        return gap == null ? true : gap >= 0.08;
      }
      if (f.kind === 'wheelspin' && S.wheels && E.wheels) {
        const k = f.axle === 'front' ? 'frontSpin' : 'rearSpin';
        return Math.abs(S.wheels[k] - E.wheels[k]) >= 0.02;
      }
      return true;
    };
    for (const f of an.findings) {
      if (!tracked(f)) continue;
      const a = has(S, f.id), b = has(E, f.id);
      // 'mixed': it shows over these laps taken together, but at neither end on its own
      f.when = a && b ? 'both' : !a && !b ? 'mixed' : !differ(f) ? 'both' : a ? 'start' : 'end';
    }
    for (const [src, when] of [[S, 'start'], [E, 'end']]) {
      for (const f of src.findings) {
        if (!tracked(f) || has(an, f.id) || !differ(f)) continue;
        const other = when === 'start' ? E : S;
        if (has(other, f.id)) continue;
        an.findings.push(Object.assign({}, f, { when, fromEnd: true, severity: +(f.severity * 0.8).toFixed(3), evidence: (f.evidence || '') + ' Seen on the ' + (when === 'start' ? L0.toLowerCase() : L1.toLowerCase()) + ' laps only.' }));
      }
    }
    const label = { start: L0 === 'Full tank' ? 'Only with a full tank' : 'Only at the start of the run (full tank, fresher tyres)', end: L1 === 'Light tank' ? 'Only with a light tank' : 'Only late in the run (light tank, older tyres)' };
    for (const f of an.findings) {
      if (f.when !== 'start' && f.when !== 'end') continue;
      f.whenText = label[f.when];
      if (goal === 'qualifying' && f.when === 'start') { f.severity = +(f.severity * 0.5).toFixed(3); f.whenText += ': not what you will have in qualifying'; }
      else if (goal === 'race') f.severity = +(f.severity * 0.85).toFixed(3);
    }
    if (goal === 'race' && S.balance && E.balance) an.balance.ends = [S.balance.matrix, E.balance.matrix];
    an.findings.sort((x, y) => y.severity - x.severity);
    return an;
  }

  STA.stint = { tyreChanges, conditions, wearRates, cleanLaps, compare, describe, goalDefault, lapsFor, apply, spread };
})(typeof window !== 'undefined' ? window : globalThis);
